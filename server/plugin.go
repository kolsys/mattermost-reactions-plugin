package main

import (
	"sync"

	"github.com/mattermost/mattermost/server/public/model"
	"github.com/mattermost/mattermost/server/public/plugin"
	"github.com/mattermost/mattermost/server/public/pluginapi"
	"github.com/pkg/errors"
)

// Plugin implements the interface expected by the Mattermost server to communicate between the server and plugin processes.
type Plugin struct {
	plugin.MattermostPlugin
	client *pluginapi.Client

	// configurationLock synchronizes access to the configuration.
	configurationLock sync.RWMutex

	// configuration is the active plugin configuration. Consult getConfiguration and
	// setConfiguration for usage.
	configuration *configuration
	botID         string

	// postLocks serializes the handling of reactions to one post: two reactions that arrive
	// together must not both find "no notification yet" and create two of them.
	postLocks keyedMutex
}

const botUsername = "reactions"

func (p *Plugin) OnActivate() error {
	p.client = pluginapi.NewClient(p.API, p.Driver)

	botID, err := p.client.Bot.EnsureBot(&model.Bot{
		Username:    botUsername,
		DisplayName: "Reactions",
		Description: "A bot account created by the Mattermost reactions plugin.",
	}, pluginapi.ProfileImagePath("/assets/icon.png"))
	if err != nil {
		return errors.Wrap(err, "failed to ensure the reactions bot")
	}
	p.botID = botID

	p.RegisterCommands()
	return nil
}

// See https://developers.mattermost.com/extend/plugins/server/reference/
