package main

import (
	"fmt"
	"sort"
	"strconv"
	"strings"

	"github.com/mattermost/mattermost/server/public/model"
)

const REACTION_KEY = "ract:"
const REACTION_OFF_KEY = "off:"
const REACTIONS_DELETED_MSG = "(Reactions deleted)"

// Props of a notification post.
const (
	propSentByPlugin   = "sent_by_plugin"
	propReactionOffset = "reaction_offset"
	// propReactionPostID is the post the reactions belong to. The feed page reads it; notifications
	// made before 0.1.5 do not have it, for them the id is taken from the link in the message.
	propReactionPostID = "reaction_post_id"
)

// mention returns "@username", or fallback when the user cannot be loaded.
func (p *Plugin) mention(userID, fallback string) string {
	user, err := p.API.GetUser(userID)
	if err != nil || user.Username == "" {
		if err != nil {
			p.API.LogError("Failed to query user", "user_id", userID, "error", err.Error())
		}
		return fallback
	}
	return "@" + user.Username
}

// buildReactionsMessage describes the reactions that count: all of them, or with needOffset only
// those made at or after offset. The reactions of the post's author do not make them a "reactor"
// but still show in the counters.
//
// Reactors and emojis are listed in the order they first appeared, so the text does not reshuffle
// when the notification is updated.
func (p *Plugin) buildReactionsMessage(reactions []*model.Reaction, userID string, offset int64, needOffset bool) string {
	counted := make([]*model.Reaction, 0, len(reactions))
	for _, r := range reactions {
		if !needOffset || r.CreateAt >= offset {
			counted = append(counted, r)
		}
	}
	sort.SliceStable(counted, func(i, j int) bool {
		if counted[i].CreateAt != counted[j].CreateAt {
			return counted[i].CreateAt < counted[j].CreateAt
		}
		if counted[i].UserId != counted[j].UserId {
			return counted[i].UserId < counted[j].UserId
		}
		return counted[i].EmojiName < counted[j].EmojiName
	})

	var reactors, emojis []string
	seenReactor := make(map[string]bool)
	emojiCount := make(map[string]int)
	for _, r := range counted {
		if r.UserId != userID && !seenReactor[r.UserId] {
			seenReactor[r.UserId] = true
			reactors = append(reactors, r.UserId)
		}
		if emojiCount[r.EmojiName] == 0 {
			emojis = append(emojis, r.EmojiName)
		}
		emojiCount[r.EmojiName]++
	}

	if len(reactors) == 0 {
		return REACTIONS_DELETED_MSG
	}

	who := p.mention(reactors[0], "Someone")
	switch {
	case len(reactors) == 2:
		who += " and " + p.mention(reactors[1], "someone else")
	case len(reactors) > 2:
		who += " and several others"
	}

	counters := make([]string, 0, len(emojis))
	for _, emoji := range emojis {
		counters = append(counters, fmt.Sprintf(":%s: %d", emoji, emojiCount[emoji]))
	}

	return fmt.Sprintf("%s reacted to your message\n%s", who, strings.Join(counters, " "))
}

// notificationsEnabled reports whether the user has not turned the notifications off (/reactions off).
func (p *Plugin) notificationsEnabled(userID string) bool {
	isTurnedOff, _ := p.API.KVGet(REACTION_OFF_KEY + userID)
	return isTurnedOff == nil
}

// notifiable reports whether reactions to the post should notify its author. Posts of bots, of
// incoming webhooks and system messages have no person behind them who wrote the text.
func (p *Plugin) notifiable(post *model.Post) bool {
	if strings.HasPrefix(post.Type, model.PostSystemMessagePrefix) {
		return false
	}
	if post.GetProp("from_webhook") == "true" || post.GetProp("from_bot") == "true" {
		return false
	}

	author, err := p.API.GetUser(post.UserId)
	if err != nil {
		// not a reason to lose a notification
		p.API.LogError("Failed to query post author", "user_id", post.UserId, "error", err.Error())
		return true
	}
	return !author.IsBot
}

func (p *Plugin) CheckFeedMessage(reaction *model.Reaction) {
	// One reaction to a post at a time: the notification is found through a KV key and created when
	// the key is absent, and two concurrent reactions would both create one.
	unlock := p.postLocks.Lock(reaction.PostId)
	defer unlock()

	configuration := p.getConfiguration()

	delay := int64(configuration.NotificationDelay)
	needOffset := configuration.ShowOnlyNew
	rKey := REACTION_KEY + reaction.PostId

	post, err := p.API.GetPost(reaction.PostId)
	if err != nil {
		p.API.LogError(
			"Failed to query post",
			"post_id", reaction.PostId,
			"error", err.Error(),
		)
		return
	}

	userID := post.UserId

	// Do not process reactions posts
	if sentByPlugin, _ := post.GetProp(propSentByPlugin).(bool); sentByPlugin {
		return
	}
	// Skip if user is turned off notifications by command
	if !p.notificationsEnabled(userID) {
		return
	}
	if !p.notifiable(post) {
		return
	}

	reactions, err := p.API.GetReactions(reaction.PostId)
	if err != nil {
		p.API.LogError(
			"Failed to query reactions",
			"post_id", reaction.PostId,
			"error", err.Error(),
		)
		return
	}

	rPostID := ""
	if brPostID, _ := p.API.KVGet(rKey); brPostID != nil {
		rPostID = string(brPostID)
	}

	// All reactions deleted, nothing to do
	if len(reactions) == 0 && rPostID == "" {
		return
	}

	// Skip yourself initialization but allow update
	if userID == reaction.UserId && rPostID == "" {
		return
	}

	// Reactions exist, try to send message in direct
	channel, err := p.API.GetDirectChannel(userID, p.botID)
	if err != nil {
		p.API.LogError(
			"Failed to get direct channel",
			"user_id", post.UserId,
			"error", err.Error(),
		)
		return
	}

	var offset int64
	var rPost *model.Post

	if rPostID != "" {
		rPost, err = p.API.GetPost(rPostID)
		if err != nil {
			p.API.LogError(
				"Could not find previous post",
				"post_id", rPostID,
				"error", err.Error(),
			)
			rPostID = ""
			rPost = nil
		} else {
			strOffset, _ := rPost.GetProp(propReactionOffset).(string)
			if pOffset, convErr := strconv.ParseInt(strOffset, 10, 64); convErr == nil {
				offset = pOffset
			}
		}
	}

	if offset == 0 {
		// If post offset not found and reactions more than one then get current reaction as offset
		if len(reactions) > 1 {
			offset = reaction.CreateAt
		} else if len(reactions) > 0 {
			offset = reactions[0].CreateAt
		}
	}

	msg := p.buildReactionsMessage(reactions, userID, offset, needOffset)

	postURL := fmt.Sprintf("%s/_redirect/pl/%s", *p.API.GetConfig().ServiceSettings.SiteURL, reaction.PostId)
	msg = fmt.Sprintf("%s\n%s", msg, postURL)

	props := map[string]any{
		propSentByPlugin:   true,
		propReactionOffset: strconv.FormatInt(offset, 10),
		propReactionPostID: reaction.PostId,
	}

	if rPost == nil {
		// No pushed yet, will create new post
		created, err := p.API.CreatePost(&model.Post{
			ChannelId: channel.Id,
			UserId:    p.botID,
			Message:   msg,
			Props:     props,
		})
		if err != nil {
			p.API.LogError(
				"Failed to create post",
				"user_id", userID,
				"error", err.Error(),
			)
			return
		}
		rPostID = created.Id
	} else {
		// Notification already exist, just update it
		rPost.Message = msg
		rPost.SetProps(props)
		if _, err := p.API.UpdatePost(rPost); err != nil {
			p.API.LogError(
				"Failed to update post",
				"user_id", userID,
				"post_id", rPostID,
				"error", err.Error(),
			)
			return
		}
	}

	// Mark post for delay notifications
	if err = p.API.KVSetWithExpiry(rKey, []byte(rPostID), delay); err != nil {
		p.API.LogError(
			"Failed to set KV",
			"key", rKey,
			"value", rPostID,
			"error", err.Error(),
		)
	}
}
