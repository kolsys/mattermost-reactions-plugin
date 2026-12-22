import manifest from './manifest';
import {getBotUserId, getFeedChannelId, loadInfo} from './client';
import ChannelOverlay from './components/channel_overlay';
import {FEED_CHANGED} from './components/feed';
import SidebarLink from './components/sidebar_link';
import {SIDEBAR_SCROLL_VAR, directChannelName, sidebarCss} from './feed';

class Plugin {
    initialize(registry: any, store: any) {
        // The "Reactions" entry opens the direct channel with the bot; while that channel is open,
        // the overlay shows the notifications as a list over it.
        registry.registerLeftSidebarHeaderComponent(SidebarLink);
        registry.registerRootComponent(ChannelOverlay);

        // The feed is the bot's posts in that channel: refresh when one comes or changes.
        const feedChanged = (message: any) => {
            const channelId = message?.broadcast?.channel_id;
            if (channelId && channelId === getFeedChannelId()) {
                window.dispatchEvent(new Event(FEED_CHANGED));
            }
        };
        for (const event of ['posted', 'post_edited', 'post_deleted']) {
            registry.registerWebSocketEventHandler(event, feedChanged);
        }

        // The mobile apps do not load this code: there the channel with the bot stays in the list.
        loadInfo().then(() => {
            const me = store.getState().entities.users.currentUserId;
            if (!me || !getBotUserId()) {
                return;
            }
            const style = document.createElement('style');
            style.id = 'reactions-plugin-sidebar';
            style.textContent = sidebarCss(directChannelName(me, getBotUserId()));
            document.head.appendChild(style);

            // The scroll position of the channel list, for the hidden row (see sidebarCss). Scroll
            // events do not bubble, so they are caught on the way down; this runs before the
            // sidebar's own handler, which reads the row's place.
            document.addEventListener('scroll', (event) => {
                const target = event.target as HTMLElement;
                if (target && target.closest && target.closest('#sidebar-left')) {
                    document.documentElement.style.setProperty(SIDEBAR_SCROLL_VAR, target.scrollTop + 'px');
                }
            }, true);
        }).catch(() => undefined);
    }
}

window.registerPlugin(manifest.id, new Plugin());
