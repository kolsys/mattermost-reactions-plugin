import React, {useEffect, useState} from 'react';
import {createPortal} from 'react-dom';

import {useBotChannel} from '../bot_channel';

import Feed from './feed';

// The web app's element that holds the channel on screen: its header, posts and message box.
const CHANNEL_VIEW_ID = 'channel_view';

// While the direct channel with the bot is open, shows the feed over that channel's own content:
// the notifications as a list instead of as messages of the bot. The channel stays what the web app
// has on screen, so the sidebar, the unread counters and the history work as for any channel; and
// were this overlay ever not shown, the user would see the channel itself.
export default function ChannelOverlay() {
    const {enabled, open: channelOpen} = useBotChannel();
    const open = enabled && channelOpen;
    const [container, setContainer] = useState<HTMLElement | null>(null);

    useEffect(() => {
        if (!open) {
            setContainer(null);
            return undefined;
        }
        // The element may not be there yet on the first load, and is another one after the web
        // app rebuilds the channel area.
        const find = () => setContainer(document.getElementById(CHANNEL_VIEW_ID));
        find();
        const timer = window.setInterval(find, 500);
        return () => window.clearInterval(timer);
    }, [open]);

    if (!open || !container) {
        return null;
    }
    return createPortal(
        <div style={{position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, zIndex: 20}}>
            <Feed/>
        </div>,
        container,
    );
}
