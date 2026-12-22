import {useEffect, useState} from 'react';
import {useSelector} from 'react-redux';

import {INFO_LOADED, getBotUserId, isEnabled} from './client';
import {directChannelName} from './feed';

// The direct channel with the bot is what the "Reactions" entry stands for in the web app.

// The bot's user id while the plugin is on for this user, '' otherwise.
function useBotUserId(): string {
    const read = () => (isEnabled() ? getBotUserId() : '');
    const [id, setId] = useState(read());
    useEffect(() => {
        const changed = () => setId(read());
        window.addEventListener(INFO_LOADED, changed);
        changed();
        return () => window.removeEventListener(INFO_LOADED, changed);
    }, []);
    return id;
}

// The id of that channel, once found: it never changes.
let botChannelId = '';

function findBotChannelId(state: any, botUserId: string): string {
    if (!botChannelId && botUserId) {
        const name = directChannelName(state.entities.users.currentUserId, botUserId);
        const channels = state.entities.channels.channels;
        for (const id of Object.keys(channels)) {
            if (channels[id].name === name) {
                botChannelId = id;
                break;
            }
        }
    }
    return botChannelId;
}

// useBotChannel tells whether the channel on screen is the one with the bot, and how many unread
// notifications it holds.
//
// When the user has turned the notifications off, the channel is an ordinary one again: enabled is
// false and the plugin shows nothing of its own.
export function useBotChannel(): {enabled: boolean; open: boolean; unread: number} {
    const botUserId = useBotUserId();
    const open = useSelector((state: any) => {
        const id = findBotChannelId(state, botUserId);
        return Boolean(id) && state.entities.channels.currentChannelId === id;
    });
    const unread = useSelector((state: any) => {
        const membership = state.entities.channels.myMembers[findBotChannelId(state, botUserId)];
        return membership ? membership.mention_count || 0 : 0;
    });
    return {enabled: Boolean(botUserId), open, unread};
}
