import React from 'react';

import manifest from './manifest';
import {getFeedChannelId} from './client';
import Feed, {FEED_CHANGED} from './components/feed';
import SidebarLink, {ReactionsIcon} from './components/sidebar_link';

const FeedPage = () => <Feed mode='page'/>;
const FeedPanel = () => <Feed mode='panel'/>;

class Plugin {
    initialize(registry: any, store: any) {
        // /<team>/<plugin id>/feed
        registry.registerNeedsTeamRoute('feed', FeedPage);
        registry.registerLeftSidebarHeaderComponent(SidebarLink);

        // The same list beside the channel, opened from the channel header.
        const panel = registry.registerRightHandSidebarComponent(FeedPanel, 'Reactions');
        registry.registerChannelHeaderButtonAction(
            <ReactionsIcon size={16}/>,
            () => store.dispatch(panel.toggleRHSPlugin),
            'Reactions',
            'Reactions to your messages',
        );

        // The feed is the bot's posts in the direct channel with it: refresh when one comes or changes.
        const feedChanged = (message: any) => {
            const channelId = message?.broadcast?.channel_id;
            if (channelId && channelId === getFeedChannelId()) {
                window.dispatchEvent(new Event(FEED_CHANGED));
            }
        };
        for (const event of ['posted', 'post_edited', 'post_deleted']) {
            registry.registerWebSocketEventHandler(event, feedChanged);
        }
    }
}

window.registerPlugin(manifest.id, new Plugin());
