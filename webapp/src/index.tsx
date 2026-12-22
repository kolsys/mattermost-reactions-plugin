import manifest from './manifest';
import {INFO_LOADED, getBotUserId, getFeedChannelId, isEnabled, loadInfo, setEnabled} from './client';
import ChannelOverlay from './components/channel_overlay';
import {FEED_CHANGED, forgetFeed} from './components/feed';
import SidebarLink from './components/sidebar_link';
import {SIDEBAR_SCROLL_VAR, directChannelName, sidebarCss} from './feed';

const STYLE_ID = 'reactions-plugin-sidebar';

class Plugin {
    private cleanup: Array<() => void> = [];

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

        // /reactions on|off: the server tells every web app of the user.
        registry.registerWebSocketEventHandler(`custom_${manifest.id}_status`, (message: any) => {
            setEnabled(Boolean(message?.data?.enabled));
        });

        // The sidebar styles (see sidebarCss) are there only while the plugin is on for the user:
        // with the notifications off the channel with the bot is an ordinary row again. The mobile
        // apps do not load this code at all.
        const applySidebarStyles = () => {
            const me = store.getState().entities.users.currentUserId;
            const existing = document.getElementById(STYLE_ID);
            if (!isEnabled() || !me || !getBotUserId()) {
                existing?.remove();
                return;
            }
            const style = existing || document.head.appendChild(document.createElement('style'));
            style.id = STYLE_ID;
            style.textContent = sidebarCss(directChannelName(me, getBotUserId()));
        };
        window.addEventListener(INFO_LOADED, applySidebarStyles);

        // The scroll position of the channel list, for the hidden row (see sidebarCss). Scroll
        // events do not bubble, so they are caught on the way down; this runs before the sidebar's
        // own handler, which reads the row's place.
        const trackSidebarScroll = (event: Event) => {
            const target = event.target as HTMLElement;
            if (target && target.closest && target.closest('#sidebar-left')) {
                document.documentElement.style.setProperty(SIDEBAR_SCROLL_VAR, target.scrollTop + 'px');
            }
        };
        document.addEventListener('scroll', trackSidebarScroll, true);

        this.cleanup.push(() => {
            window.removeEventListener(INFO_LOADED, applySidebarStyles);
            document.removeEventListener('scroll', trackSidebarScroll, true);
            document.getElementById(STYLE_ID)?.remove();
            document.documentElement.style.removeProperty(SIDEBAR_SCROLL_VAR);
        });

        // After the connection to the server comes back (it may have been restarted, the plugin
        // changed), ask again who the bot is and whether the plugin is on for the user.
        registry.registerReconnectHandler(() => {
            loadInfo().catch(() => undefined);
        });

        loadInfo().catch(() => undefined);
    }

    // Called by the web app when the plugin is disabled, removed or replaced: what was registered
    // through the registry it removes itself, the rest is undone here.
    uninitialize() {
        setEnabled(false);
        forgetFeed();
        this.cleanup.forEach((undo) => undo());
        this.cleanup = [];
    }
}

window.registerPlugin(manifest.id, new Plugin());
