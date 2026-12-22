import manifest from './manifest';
import {apiUrl, csrfToken} from './feed';
import type {FeedResponse, Post} from './feed';

export const FEED_PAGE_SIZE = 30;

// Dispatched on window once the bot's user id is known.
export const INFO_LOADED = 'reactions-info-loaded';

// The direct channel with the bot, known after the first feed request. The WebSocket handler in
// index.tsx uses it to tell which events change the feed.
let feedChannelId = '';
let botUserId = '';
let botUsername = '';

export function getFeedChannelId(): string {
    return feedChannelId;
}

export function getBotUserId(): string {
    return botUserId;
}

export function getBotUsername(): string {
    return botUsername;
}

async function request(path: string, init?: RequestInit) {
    const response = await fetch(apiUrl(window.basename, path), {
        credentials: 'same-origin',
        ...init,
        headers: {'X-Requested-With': 'XMLHttpRequest', ...(init && init.headers)},
    });
    if (!response.ok) {
        throw new Error(`${path}: HTTP ${response.status}`);
    }
    return response.json();
}

function post(path: string, body: unknown) {
    return request(path, {
        method: 'POST',
        headers: {'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken(document.cookie)},
        body: JSON.stringify(body),
    });
}

export async function loadInfo(): Promise<void> {
    const info = await request(`/plugins/${manifest.id}/api/v1/info`);
    botUserId = info.bot_user_id || '';
    botUsername = info.bot_username || '';
    window.dispatchEvent(new Event(INFO_LOADED));
}

export async function fetchFeed(page: number): Promise<FeedResponse> {
    const feed: FeedResponse = await request(`/plugins/${manifest.id}/api/v1/feed?page=${page}&per_page=${FEED_PAGE_SIZE}`);
    feedChannelId = feed.channel_id;
    return feed;
}

// fetchPosts loads posts through the regular API: the server returns only the ones this user can
// read, with their text as the user is allowed to see it.
export async function fetchPosts(ids: string[]): Promise<Post[]> {
    if (ids.length === 0) {
        return [];
    }
    return post('/api/v4/posts/ids', ids);
}

// markRead tells the server the user has seen the channel, as opening it would. The server then
// notifies the user's sessions, this one included, and the unread counters clear.
export function markRead(channelId: string): Promise<unknown> {
    return post('/api/v4/channels/members/me/view', {channel_id: channelId, prev_channel_id: ''});
}
