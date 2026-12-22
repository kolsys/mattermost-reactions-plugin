package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/mattermost/mattermost/server/public/model"
	"github.com/mattermost/mattermost/server/public/plugin/plugintest"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

// fakeServer is the part of a Mattermost server the plugin talks to, kept in memory.
type fakeServer struct {
	mu          sync.Mutex
	posts       map[string]*model.Post
	users       map[string]*model.User
	reactions   map[string][]*model.Reaction
	kv          map[string][]byte
	kvExpiry    map[string]int64
	created     int
	updated     int
	createDelay time.Duration
	clock       int64
	events      []wsEvent
}

// wsEvent is a WebSocket event the plugin sent to one user.
type wsEvent struct {
	name    string
	payload map[string]any
	userID  string
}

const siteURL = "https://chat.example.com"

func notFound() *model.AppError {
	return model.NewAppError("test", "not_found", nil, "", http.StatusNotFound)
}

func newTestPlugin(t *testing.T) (*Plugin, *fakeServer) {
	t.Helper()

	s := &fakeServer{
		posts:     map[string]*model.Post{},
		users:     map[string]*model.User{},
		reactions: map[string][]*model.Reaction{},
		kv:        map[string][]byte{},
		kvExpiry:  map[string]int64{},
		clock:     1000,
	}
	api := &plugintest.API{}

	api.On("GetPost", mock.Anything).Return(func(id string) (*model.Post, *model.AppError) {
		s.mu.Lock()
		defer s.mu.Unlock()
		if post, ok := s.posts[id]; ok {
			return post.Clone(), nil
		}
		return nil, notFound()
	})
	api.On("GetUser", mock.Anything).Return(func(id string) (*model.User, *model.AppError) {
		s.mu.Lock()
		defer s.mu.Unlock()
		if user, ok := s.users[id]; ok {
			return user, nil
		}
		return nil, notFound()
	})
	api.On("GetReactions", mock.Anything).Return(func(postID string) ([]*model.Reaction, *model.AppError) {
		s.mu.Lock()
		defer s.mu.Unlock()
		return append([]*model.Reaction{}, s.reactions[postID]...), nil
	})
	api.On("KVGet", mock.Anything).Return(func(key string) ([]byte, *model.AppError) {
		s.mu.Lock()
		defer s.mu.Unlock()
		return s.kv[key], nil
	})
	api.On("KVSetWithExpiry", mock.Anything, mock.Anything, mock.Anything).Return(func(key string, value []byte, expire int64) *model.AppError {
		s.mu.Lock()
		defer s.mu.Unlock()
		s.kv[key] = value
		s.kvExpiry[key] = expire
		return nil
	})
	api.On("GetDirectChannel", mock.Anything, mock.Anything).Return(func(a, b string) (*model.Channel, *model.AppError) {
		return &model.Channel{Id: "dm-" + a, Type: model.ChannelTypeDirect}, nil
	})
	api.On("CreatePost", mock.Anything).Return(func(post *model.Post) (*model.Post, *model.AppError) {
		time.Sleep(s.createDelay)
		s.mu.Lock()
		defer s.mu.Unlock()
		s.created++
		s.clock++
		saved := post.Clone()
		saved.Id = model.NewId()
		saved.CreateAt = s.clock
		saved.UpdateAt = s.clock
		s.posts[saved.Id] = saved
		return saved.Clone(), nil
	})
	api.On("UpdatePost", mock.Anything).Return(func(post *model.Post) (*model.Post, *model.AppError) {
		s.mu.Lock()
		defer s.mu.Unlock()
		if _, ok := s.posts[post.Id]; !ok {
			return nil, notFound()
		}
		s.updated++
		s.clock++
		saved := post.Clone()
		saved.UpdateAt = s.clock
		s.posts[saved.Id] = saved
		return saved.Clone(), nil
	})
	api.On("GetPostsForChannel", mock.Anything, mock.Anything, mock.Anything).Return(func(channelID string, page, perPage int) (*model.PostList, *model.AppError) {
		s.mu.Lock()
		defer s.mu.Unlock()
		var inChannel []*model.Post
		for _, post := range s.posts {
			if post.ChannelId == channelID {
				inChannel = append(inChannel, post.Clone())
			}
		}
		// newest first, as the server returns them
		for i := range inChannel {
			for j := i + 1; j < len(inChannel); j++ {
				if inChannel[j].CreateAt > inChannel[i].CreateAt {
					inChannel[i], inChannel[j] = inChannel[j], inChannel[i]
				}
			}
		}
		list := model.NewPostList()
		for i := page * perPage; i < len(inChannel) && i < (page+1)*perPage; i++ {
			list.AddPost(inChannel[i])
			list.AddOrder(inChannel[i].Id)
		}
		return list, nil
	})
	api.On("KVSet", mock.Anything, mock.Anything).Return(func(key string, value []byte) *model.AppError {
		s.mu.Lock()
		defer s.mu.Unlock()
		s.kv[key] = value
		return nil
	})
	api.On("KVDelete", mock.Anything).Return(func(key string) *model.AppError {
		s.mu.Lock()
		defer s.mu.Unlock()
		delete(s.kv, key)
		return nil
	})
	api.On("PublishWebSocketEvent", mock.Anything, mock.Anything, mock.Anything).Run(func(args mock.Arguments) {
		s.mu.Lock()
		defer s.mu.Unlock()
		s.events = append(s.events, wsEvent{args.String(0), args.Get(1).(map[string]any), args.Get(2).(*model.WebsocketBroadcast).UserId})
	})
	config := &model.Config{}
	config.ServiceSettings.SiteURL = model.NewString(siteURL)
	api.On("GetConfig").Return(config)
	for args := 1; args <= 9; args += 2 {
		api.On("LogError", make([]any, args)...).Maybe()
		api.ExpectedCalls[len(api.ExpectedCalls)-1].Arguments = anyArgs(args)
	}

	p := &Plugin{botID: model.NewId()}
	p.SetAPI(api)
	p.setConfiguration(&configuration{NotificationDelay: 21600, ShowOnlyNew: true})
	s.users[p.botID] = &model.User{Id: p.botID, Username: "reactions", IsBot: true}
	return p, s
}

func anyArgs(n int) mock.Arguments {
	args := make(mock.Arguments, n)
	for i := range args {
		args[i] = mock.Anything
	}
	return args
}

func (s *fakeServer) addUser(username string) string {
	id := model.NewId()
	s.users[id] = &model.User{Id: id, Username: username}
	return id
}

func (s *fakeServer) addPost(userID string) *model.Post {
	s.clock++
	post := &model.Post{Id: model.NewId(), UserId: userID, ChannelId: model.NewId(), Message: "hello", CreateAt: s.clock}
	s.posts[post.Id] = post
	return post
}

// react stores a reaction the way the server has it by the time the hook runs.
func (s *fakeServer) react(postID, userID, emoji string) *model.Reaction {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.clock++
	reaction := &model.Reaction{PostId: postID, UserId: userID, EmojiName: emoji, CreateAt: s.clock}
	s.reactions[postID] = append(s.reactions[postID], reaction)
	return reaction
}

// notifications returns the bot's posts to the user.
func (s *fakeServer) notifications(userID string) []*model.Post {
	s.mu.Lock()
	defer s.mu.Unlock()
	var found []*model.Post
	for _, post := range s.posts {
		if post.ChannelId == "dm-"+userID {
			found = append(found, post)
		}
	}
	return found
}

func TestBuildReactionsMessage(t *testing.T) {
	p, s := newTestPlugin(t)
	author := s.addUser("author")
	alice := s.addUser("alice")
	bob := s.addUser("bob")
	carol := s.addUser("carol")

	r := func(userID, emoji string, at int64) *model.Reaction {
		return &model.Reaction{UserId: userID, EmojiName: emoji, CreateAt: at}
	}

	t.Run("one reactor", func(t *testing.T) {
		msg := p.buildReactionsMessage([]*model.Reaction{r(alice, "+1", 10)}, author, 0, false)
		assert.Equal(t, "@alice reacted to your message\n:+1: 1", msg)
	})

	t.Run("two reactors and emojis keep the order they appeared in, whatever order they are passed in", func(t *testing.T) {
		reactions := []*model.Reaction{r(bob, "heart", 20), r(alice, "+1", 10), r(bob, "+1", 30)}
		want := "@alice and @bob reacted to your message\n:+1: 2 :heart: 1"
		assert.Equal(t, want, p.buildReactionsMessage(reactions, author, 0, false))

		reversed := []*model.Reaction{reactions[2], reactions[1], reactions[0]}
		assert.Equal(t, want, p.buildReactionsMessage(reversed, author, 0, false))
		for i := 0; i < 20; i++ {
			assert.Equal(t, want, p.buildReactionsMessage(reactions, author, 0, false))
		}
	})

	t.Run("more than two reactors", func(t *testing.T) {
		reactions := []*model.Reaction{r(alice, "+1", 10), r(bob, "+1", 20), r(carol, "+1", 30)}
		assert.Equal(t, "@alice and several others reacted to your message\n:+1: 3", p.buildReactionsMessage(reactions, author, 0, false))
	})

	t.Run("the author's own reaction is counted but the author is not a reactor", func(t *testing.T) {
		reactions := []*model.Reaction{r(alice, "+1", 10), r(author, "+1", 20)}
		assert.Equal(t, "@alice reacted to your message\n:+1: 2", p.buildReactionsMessage(reactions, author, 0, false))
	})

	t.Run("only reactions from the offset on", func(t *testing.T) {
		reactions := []*model.Reaction{r(alice, "+1", 10), r(bob, "heart", 20)}
		assert.Equal(t, "@bob reacted to your message\n:heart: 1", p.buildReactionsMessage(reactions, author, 20, true))
		assert.Equal(t, "@alice and @bob reacted to your message\n:+1: 1 :heart: 1", p.buildReactionsMessage(reactions, author, 20, false))
	})

	t.Run("nobody but the author", func(t *testing.T) {
		assert.Equal(t, REACTIONS_DELETED_MSG, p.buildReactionsMessage(nil, author, 0, false))
		assert.Equal(t, REACTIONS_DELETED_MSG, p.buildReactionsMessage([]*model.Reaction{r(author, "+1", 10)}, author, 0, false))
	})

	t.Run("a user that cannot be loaded does not leave a bare @", func(t *testing.T) {
		gone := model.NewId()
		assert.Equal(t, "Someone reacted to your message\n:+1: 1", p.buildReactionsMessage([]*model.Reaction{r(gone, "+1", 10)}, author, 0, false))
		assert.Equal(t, "@alice and someone else reacted to your message\n:+1: 2",
			p.buildReactionsMessage([]*model.Reaction{r(alice, "+1", 10), r(gone, "+1", 20)}, author, 0, false))
	})
}

func TestCheckFeedMessage(t *testing.T) {
	t.Run("first reaction creates the notification, the next ones update it", func(t *testing.T) {
		p, s := newTestPlugin(t)
		author := s.addUser("author")
		alice := s.addUser("alice")
		bob := s.addUser("bob")
		post := s.addPost(author)

		p.CheckFeedMessage(s.react(post.Id, alice, "+1"))

		notes := s.notifications(author)
		require.Len(t, notes, 1)
		note := notes[0]
		assert.Equal(t, p.botID, note.UserId)
		assert.Equal(t, "@alice reacted to your message\n:+1: 1\n"+siteURL+"/_redirect/pl/"+post.Id, note.Message)
		assert.Equal(t, true, note.GetProp(propSentByPlugin))
		assert.Equal(t, post.Id, note.GetProp(propReactionPostID))
		assert.Equal(t, []byte(note.Id), s.kv[REACTION_KEY+post.Id])
		assert.Equal(t, int64(21600), s.kvExpiry[REACTION_KEY+post.Id])

		p.CheckFeedMessage(s.react(post.Id, bob, "heart"))

		notes = s.notifications(author)
		require.Len(t, notes, 1, "the second reaction must not create a second notification")
		assert.Equal(t, note.Id, notes[0].Id)
		assert.Equal(t, "@alice and @bob reacted to your message\n:+1: 1 :heart: 1\n"+siteURL+"/_redirect/pl/"+post.Id, notes[0].Message)
		assert.Equal(t, 1, s.created)
		assert.Equal(t, 1, s.updated)
	})

	t.Run("a new notification starts when the previous one has expired", func(t *testing.T) {
		p, s := newTestPlugin(t)
		author := s.addUser("author")
		alice := s.addUser("alice")
		bob := s.addUser("bob")
		post := s.addPost(author)

		p.CheckFeedMessage(s.react(post.Id, alice, "+1"))
		delete(s.kv, REACTION_KEY+post.Id) // the key has expired

		p.CheckFeedMessage(s.react(post.Id, bob, "heart"))

		notes := s.notifications(author)
		require.Len(t, notes, 2)
		var second *model.Post
		for _, note := range notes {
			if string(s.kv[REACTION_KEY+post.Id]) == note.Id {
				second = note
			}
		}
		require.NotNil(t, second)
		assert.Equal(t, "@bob reacted to your message\n:heart: 1\n"+siteURL+"/_redirect/pl/"+post.Id, second.Message,
			"with ShowOnlyNew the new notification covers only the new reaction")
	})

	t.Run("removing the last reaction marks the notification", func(t *testing.T) {
		p, s := newTestPlugin(t)
		author := s.addUser("author")
		alice := s.addUser("alice")
		post := s.addPost(author)

		reaction := s.react(post.Id, alice, "+1")
		p.CheckFeedMessage(reaction)
		s.reactions[post.Id] = nil
		p.CheckFeedMessage(reaction)

		notes := s.notifications(author)
		require.Len(t, notes, 1)
		assert.Equal(t, REACTIONS_DELETED_MSG+"\n"+siteURL+"/_redirect/pl/"+post.Id, notes[0].Message)
	})

	noNotification := map[string]func(p *Plugin, s *fakeServer, author string) (*model.Post, string){
		"the author's own reaction": func(p *Plugin, s *fakeServer, author string) (*model.Post, string) {
			return s.addPost(author), author
		},
		"the author turned notifications off": func(p *Plugin, s *fakeServer, author string) (*model.Post, string) {
			s.kv[REACTION_OFF_KEY+author] = []byte("1")
			return s.addPost(author), s.addUser("alice")
		},
		"a reaction to a notification post": func(p *Plugin, s *fakeServer, author string) (*model.Post, string) {
			post := s.addPost(author)
			post.AddProp(propSentByPlugin, true)
			return post, s.addUser("alice")
		},
		"a post of a bot": func(p *Plugin, s *fakeServer, author string) (*model.Post, string) {
			s.users[author].IsBot = true
			return s.addPost(author), s.addUser("alice")
		},
		"a post of an incoming webhook": func(p *Plugin, s *fakeServer, author string) (*model.Post, string) {
			post := s.addPost(author)
			post.AddProp("from_webhook", "true")
			return post, s.addUser("alice")
		},
		"a system message": func(p *Plugin, s *fakeServer, author string) (*model.Post, string) {
			post := s.addPost(author)
			post.Type = model.PostTypeJoinChannel
			return post, s.addUser("alice")
		},
	}
	for name, setup := range noNotification {
		t.Run("no notification for "+name, func(t *testing.T) {
			p, s := newTestPlugin(t)
			author := s.addUser("author")
			post, reactor := setup(p, s, author)

			p.CheckFeedMessage(s.react(post.Id, reactor, "+1"))

			assert.Empty(t, s.notifications(author))
			assert.Zero(t, s.created)
		})
	}

	t.Run("an author that cannot be loaded still gets the notification", func(t *testing.T) {
		p, s := newTestPlugin(t)
		author := model.NewId() // not in the user store
		alice := s.addUser("alice")
		post := s.addPost(author)

		p.CheckFeedMessage(s.react(post.Id, alice, "+1"))

		assert.Len(t, s.notifications(author), 1)
	})

	t.Run("reactions that arrive together make one notification", func(t *testing.T) {
		p, s := newTestPlugin(t)
		s.createDelay = 20 * time.Millisecond // widen the window between "no notification yet" and "created"
		author := s.addUser("author")
		post := s.addPost(author)

		const reactors = 8
		var wg sync.WaitGroup
		for i := 0; i < reactors; i++ {
			reaction := s.react(post.Id, s.addUser("user"+string(rune('a'+i))), "+1")
			wg.Add(1)
			go func() {
				defer wg.Done()
				p.CheckFeedMessage(reaction)
			}()
		}
		wg.Wait()

		assert.Len(t, s.notifications(author), 1)
		assert.Equal(t, 1, s.created)
		assert.Equal(t, reactors-1, s.updated)
		assert.Empty(t, p.postLocks.locks, "the lock table is empty when nobody works on a post")
	})

	t.Run("different posts do not wait for each other", func(t *testing.T) {
		p, s := newTestPlugin(t)
		s.createDelay = 100 * time.Millisecond
		alice := s.addUser("alice")

		const posts = 6
		start := time.Now()
		var wg sync.WaitGroup
		for i := 0; i < posts; i++ {
			post := s.addPost(s.addUser("author" + string(rune('a'+i))))
			reaction := s.react(post.Id, alice, "+1")
			wg.Add(1)
			go func() {
				defer wg.Done()
				p.CheckFeedMessage(reaction)
			}()
		}
		wg.Wait()

		assert.Equal(t, posts, s.created)
		assert.Less(t, time.Since(start), time.Duration(posts)*s.createDelay/2, "the notifications were created one after another")
	})
}

func TestFeedItemFromPost(t *testing.T) {
	target := model.NewId()
	link := siteURL + "/_redirect/pl/" + target

	t.Run("target post from the prop", func(t *testing.T) {
		post := &model.Post{Id: model.NewId(), Message: "@alice reacted to your message\n:+1: 1\n" + link, CreateAt: 5, UpdateAt: 7}
		post.AddProp(propReactionPostID, target)

		item, ok := feedItemFromPost(post)

		require.True(t, ok)
		assert.Equal(t, feedItem{ID: post.Id, PostID: target, Message: "@alice reacted to your message\n:+1: 1", CreateAt: 5, UpdateAt: 7}, item)
	})

	t.Run("target post from the link, for notifications made before the prop existed", func(t *testing.T) {
		post := &model.Post{Id: model.NewId(), Message: "@alice reacted to your message\n:+1: 1 \n" + link}

		item, ok := feedItemFromPost(post)

		require.True(t, ok)
		assert.Equal(t, target, item.PostID)
		assert.Equal(t, "@alice reacted to your message\n:+1: 1", item.Message)
	})

	t.Run("a notification whose reactions are gone is not an item", func(t *testing.T) {
		_, ok := feedItemFromPost(&model.Post{Message: REACTIONS_DELETED_MSG + "\n" + link})
		assert.False(t, ok)
	})

	t.Run("a post that does not name its target is not an item", func(t *testing.T) {
		_, ok := feedItemFromPost(&model.Post{Message: "hello"})
		assert.False(t, ok)
	})
}

func TestServeHTTP(t *testing.T) {
	get := func(p *Plugin, method, target, userID string) *httptest.ResponseRecorder {
		request := httptest.NewRequest(method, target, nil)
		if userID != "" {
			request.Header.Set("Mattermost-User-Id", userID)
		}
		recorder := httptest.NewRecorder()
		p.ServeHTTP(nil, recorder, request)
		return recorder
	}

	t.Run("rejects what it does not serve", func(t *testing.T) {
		p, s := newTestPlugin(t)
		user := s.addUser("author")

		assert.Equal(t, http.StatusUnauthorized, get(p, http.MethodGet, "/api/v1/feed", "").Code)
		assert.Equal(t, http.StatusNotFound, get(p, http.MethodGet, "/api/v1/other", user).Code)
		assert.Equal(t, http.StatusMethodNotAllowed, get(p, http.MethodPost, "/api/v1/feed", user).Code)
	})

	t.Run("info names the bot, for a signed-in user only", func(t *testing.T) {
		p, s := newTestPlugin(t)

		assert.Equal(t, http.StatusUnauthorized, get(p, http.MethodGet, "/api/v1/info", "").Code)
		assert.JSONEq(t, `{"bot_user_id": "`+p.botID+`", "bot_username": "reactions", "enabled": true}`, get(p, http.MethodGet, "/api/v1/info", s.addUser("author")).Body.String())
	})

	t.Run("info says when the user has turned the notifications off", func(t *testing.T) {
		p, s := newTestPlugin(t)
		user := s.addUser("author")
		s.kv[REACTION_OFF_KEY+user] = []byte("1")

		assert.JSONEq(t, `{"bot_user_id": "`+p.botID+`", "bot_username": "reactions", "enabled": false}`, get(p, http.MethodGet, "/api/v1/info", user).Body.String())
	})

	t.Run("returns the user's notifications, newest first", func(t *testing.T) {
		p, s := newTestPlugin(t)
		author := s.addUser("author")
		alice := s.addUser("alice")
		other := s.addUser("other")
		first := s.addPost(author)
		second := s.addPost(author)
		foreign := s.addPost(other)

		p.CheckFeedMessage(s.react(first.Id, alice, "+1"))
		p.CheckFeedMessage(s.react(second.Id, alice, "heart"))
		p.CheckFeedMessage(s.react(foreign.Id, alice, "tada"))
		// what else can sit in the direct channel with the bot
		s.posts["typed"] = &model.Post{Id: "typed", ChannelId: "dm-" + author, UserId: author, Message: "/reactions off", CreateAt: 9000}
		s.posts["reply"] = &model.Post{Id: "reply", ChannelId: "dm-" + author, UserId: p.botID, Message: "The Reactions is turned off", CreateAt: 9001}

		recorder := get(p, http.MethodGet, "/api/v1/feed", author)

		require.Equal(t, http.StatusOK, recorder.Code)
		assert.Equal(t, "application/json", recorder.Header().Get("Content-Type"))
		var feed feedResponse
		require.NoError(t, json.Unmarshal(recorder.Body.Bytes(), &feed))
		assert.Equal(t, "dm-"+author, feed.ChannelID)
		assert.False(t, feed.HasMore)
		require.Len(t, feed.Items, 2)
		assert.Equal(t, second.Id, feed.Items[0].PostID)
		assert.Equal(t, "@alice reacted to your message\n:heart: 1", feed.Items[0].Message)
		assert.Equal(t, first.Id, feed.Items[1].PostID)
	})

	t.Run("pages", func(t *testing.T) {
		p, s := newTestPlugin(t)
		author := s.addUser("author")
		alice := s.addUser("alice")
		for i := 0; i < 5; i++ {
			p.CheckFeedMessage(s.react(s.addPost(author).Id, alice, "+1"))
		}

		var feed feedResponse
		require.NoError(t, json.Unmarshal(get(p, http.MethodGet, "/api/v1/feed?per_page=2", author).Body.Bytes(), &feed))
		assert.Len(t, feed.Items, 2)
		assert.True(t, feed.HasMore)

		require.NoError(t, json.Unmarshal(get(p, http.MethodGet, "/api/v1/feed?per_page=2&page=2", author).Body.Bytes(), &feed))
		assert.Len(t, feed.Items, 1)
		assert.False(t, feed.HasMore)

		require.NoError(t, json.Unmarshal(get(p, http.MethodGet, "/api/v1/feed?per_page=100000&page=-3", author).Body.Bytes(), &feed))
		assert.Len(t, feed.Items, 5, "out-of-range values are clamped")
	})

	t.Run("an empty feed is an empty list, not null", func(t *testing.T) {
		p, s := newTestPlugin(t)

		recorder := get(p, http.MethodGet, "/api/v1/feed", s.addUser("author"))

		assert.JSONEq(t, `{"channel_id": "dm-`+lastUserID(s, "author")+`", "items": [], "has_more": false}`, recorder.Body.String())
	})
}

func lastUserID(s *fakeServer, username string) string {
	for id, user := range s.users {
		if user.Username == username {
			return id
		}
	}
	return ""
}

func TestExecuteCommand(t *testing.T) {
	run := func(p *Plugin, userID, command string) *model.CommandResponse {
		response, appErr := p.ExecuteCommand(nil, &model.CommandArgs{UserId: userID, Command: command})
		require.Nil(t, appErr)
		return response
	}

	t.Run("off stops the notifications and tells the user's web apps", func(t *testing.T) {
		p, s := newTestPlugin(t)
		author := s.addUser("author")
		alice := s.addUser("alice")

		run(p, author, "/reactions off")

		assert.False(t, p.notificationsEnabled(author))
		assert.True(t, p.notificationsEnabled(alice))
		assert.Equal(t, []wsEvent{{wsEventStatus, map[string]any{"enabled": false}, author}}, s.events)

		p.CheckFeedMessage(s.react(s.addPost(author).Id, alice, "+1"))
		assert.Empty(t, s.notifications(author))
	})

	t.Run("on brings them back", func(t *testing.T) {
		p, s := newTestPlugin(t)
		author := s.addUser("author")
		run(p, author, "/reactions off")

		run(p, author, "/reactions ON")

		assert.True(t, p.notificationsEnabled(author))
		assert.Equal(t, wsEvent{wsEventStatus, map[string]any{"enabled": true}, author}, s.events[len(s.events)-1])
	})

	t.Run("anything else changes nothing and sends nothing", func(t *testing.T) {
		p, s := newTestPlugin(t)
		author := s.addUser("author")

		assert.Contains(t, run(p, author, "/reactions").Text, "specify")
		assert.Contains(t, run(p, author, "/reactions maybe").Text, "specify")

		assert.True(t, p.notificationsEnabled(author))
		assert.Empty(t, s.events)
	})
}

func TestKeyedMutex(t *testing.T) {
	var locks keyedMutex
	var inside, peak int32
	var mu sync.Mutex

	var wg sync.WaitGroup
	for i := 0; i < 50; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			unlock := locks.Lock("post")
			mu.Lock()
			inside++
			if inside > peak {
				peak = inside
			}
			mu.Unlock()
			time.Sleep(time.Millisecond)
			mu.Lock()
			inside--
			mu.Unlock()
			unlock()
		}()
	}
	wg.Wait()

	assert.Equal(t, int32(1), peak, "one holder at a time")
	assert.Empty(t, locks.locks)
}
