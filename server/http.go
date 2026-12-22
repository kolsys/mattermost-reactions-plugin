package main

import (
	"encoding/json"
	"net/http"
	"regexp"
	"strconv"
	"strings"

	"github.com/mattermost/mattermost/server/public/model"
	"github.com/mattermost/mattermost/server/public/plugin"
)

const (
	feedDefaultPerPage = 30
	feedMaxPerPage     = 100
)

// feedItem is one notification of the user's feed.
type feedItem struct {
	// ID is the notification post, in the direct channel with the bot.
	ID string `json:"id"`
	// PostID is the post that got the reactions. The client loads it itself, through the regular
	// API, so the server's own access checks apply.
	PostID string `json:"post_id"`
	// Message is the notification text without the link line.
	Message  string `json:"message"`
	CreateAt int64  `json:"create_at"`
	UpdateAt int64  `json:"update_at"`
}

type feedResponse struct {
	// ChannelID is the direct channel with the bot: the client refreshes the page on its events.
	ChannelID string     `json:"channel_id"`
	Items     []feedItem `json:"items"`
	HasMore   bool       `json:"has_more"`
}

type infoResponse struct {
	BotUserID   string `json:"bot_user_id"`
	BotUsername string `json:"bot_username"`
	// Enabled is false when the user has turned the notifications off: the web app then leaves
	// the sidebar as it is, without the "Reactions" entry.
	Enabled bool `json:"enabled"`
}

var permalinkPostID = regexp.MustCompile(`/_redirect/pl/([a-z0-9]{26})`)

// ServeHTTP serves the plugin's API under /plugins/<plugin id>/.
func (p *Plugin) ServeHTTP(_ *plugin.Context, w http.ResponseWriter, r *http.Request) {
	if r.URL.Path != "/api/v1/feed" && r.URL.Path != "/api/v1/info" {
		http.NotFound(w, r)
		return
	}
	if r.Method != http.MethodGet {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	// The server sets this header for an authenticated session and removes it otherwise.
	userID := r.Header.Get("Mattermost-User-Id")
	if userID == "" {
		http.Error(w, "not authorized", http.StatusUnauthorized)
		return
	}

	if r.URL.Path == "/api/v1/info" {
		// The web app finds the direct channel with the bot by this id.
		writeJSON(p, w, infoResponse{BotUserID: p.botID, BotUsername: botUsername, Enabled: p.notificationsEnabled(userID)})
		return
	}

	page := queryInt(r, "page", 0, 0, 1<<20)
	perPage := queryInt(r, "per_page", feedDefaultPerPage, 1, feedMaxPerPage)

	feed, appErr := p.feed(userID, page, perPage)
	if appErr != nil {
		p.API.LogError("Failed to build the reactions feed", "user_id", userID, "error", appErr.Error())
		http.Error(w, "failed to load the feed", http.StatusInternalServerError)
		return
	}

	writeJSON(p, w, feed)
}

func writeJSON(p *Plugin, w http.ResponseWriter, value any) {
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(value); err != nil {
		p.API.LogError("Failed to write a response", "error", err.Error())
	}
}

// feed returns a page of the user's notifications, newest first: the bot's posts in the direct
// channel with the user. A page is a page of that channel, so it may hold fewer items than perPage.
func (p *Plugin) feed(userID string, page, perPage int) (*feedResponse, *model.AppError) {
	channel, appErr := p.API.GetDirectChannel(userID, p.botID)
	if appErr != nil {
		return nil, appErr
	}
	list, appErr := p.API.GetPostsForChannel(channel.Id, page, perPage)
	if appErr != nil {
		return nil, appErr
	}

	feed := &feedResponse{ChannelID: channel.Id, Items: []feedItem{}, HasMore: len(list.Order) == perPage}
	for _, id := range list.Order {
		post := list.Posts[id]
		if post == nil || post.DeleteAt != 0 || post.UserId != p.botID {
			continue
		}
		if sentByPlugin, _ := post.GetProp(propSentByPlugin).(bool); !sentByPlugin {
			continue
		}
		item, ok := feedItemFromPost(post)
		if !ok {
			continue
		}
		feed.Items = append(feed.Items, item)
	}
	return feed, nil
}

// feedItemFromPost reads a notification post. ok is false for a notification whose reactions are
// all gone, and for one that does not say which post it is about.
func feedItemFromPost(post *model.Post) (feedItem, bool) {
	lines := strings.Split(post.Message, "\n")
	if strings.TrimSpace(lines[0]) == REACTIONS_DELETED_MSG {
		return feedItem{}, false
	}

	postID, _ := post.GetProp(propReactionPostID).(string)
	if !model.IsValidId(postID) {
		match := permalinkPostID.FindStringSubmatch(post.Message)
		if match == nil {
			return feedItem{}, false
		}
		postID = match[1]
	}

	// the last line is the link to the post
	if last := lines[len(lines)-1]; permalinkPostID.MatchString(last) {
		lines = lines[:len(lines)-1]
	}

	return feedItem{
		ID:       post.Id,
		PostID:   postID,
		Message:  strings.TrimSpace(strings.Join(lines, "\n")),
		CreateAt: post.CreateAt,
		UpdateAt: post.UpdateAt,
	}, true
}

func queryInt(r *http.Request, name string, def, lowest, highest int) int {
	value, err := strconv.Atoi(r.URL.Query().Get(name))
	if err != nil {
		return def
	}
	if value < lowest {
		return lowest
	}
	if value > highest {
		return highest
	}
	return value
}
