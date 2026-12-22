import manifest from './manifest';
import {apiUrl, csrfToken} from './feed';
import type {FeedResponse, Post} from './feed';

export const FEED_PAGE_SIZE = 30;

// The direct channel with the bot, known after the first feed request. The WebSocket handler in
// index.tsx uses it to tell which events change the feed.
let feedChannelId = '';

export function getFeedChannelId(): string {
    return feedChannelId;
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
    return request('/api/v4/posts/ids', {
        method: 'POST',
        headers: {'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken(document.cookie)},
        body: JSON.stringify(ids),
    });
}
