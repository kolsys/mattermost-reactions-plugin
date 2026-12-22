import {useEffect, useState} from 'react';
import {useSelector} from 'react-redux';

import {INFO_LOADED, getBotUserId} from './client';
import {directChannelName} from './feed';

// The direct channel with the bot is what the "Reactions" entry stands for in the web app.

function useBotUserId(): string {
    const [id, setId] = useState(getBotUserId());
    useEffect(() => {
        const loaded = () => setId(getBotUserId());
        window.addEventListener(INFO_LOADED, loaded);
        loaded();
        return () => window.removeEventListener(INFO_LOADED, loaded);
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
export function useBotChannel(): {open: boolean; unread: number} {
    const botUserId = useBotUserId();
    const open = useSelector((state: any) => {
        const id = findBotChannelId(state, botUserId);
        return Boolean(id) && state.entities.channels.currentChannelId === id;
    });
    const unread = useSelector((state: any) => {
        const membership = state.entities.channels.myMembers[findBotChannelId(state, botUserId)];
        return membership ? membership.mention_count || 0 : 0;
    });
    return {open, unread};
}
