// The feed data and everything about it that needs neither React nor the DOM.

export type FeedItem = {
    id: string; // the notification post, in the direct channel with the bot
    post_id: string; // the post that got the reactions
    message: string; // who reacted and with what
    create_at: number;
    update_at: number;
};

export type FeedResponse = {
    channel_id: string;
    items: FeedItem[];
    has_more: boolean;
};

export type Post = {
    id: string;
    channel_id: string;
    message: string;
    delete_at?: number;
};

export type Card = {
    item: FeedItem;
    post?: Post; // absent when the post is deleted or the user can no longer read it
};

// directChannelName is the name the server gives the direct channel of two users.
export function directChannelName(userA: string, userB: string): string {
    return userA < userB ? `${userA}__${userB}` : `${userB}__${userA}`;
}

// The CSS variable that carries the scroll position of the channel list, see sidebarCss.
export const SIDEBAR_SCROLL_VAR = '--reactions-sidebar-scroll';

// sidebarCss adjusts the channel sidebar of the web app for the "Reactions" entry, which stands
// for the direct channel with the bot.
//
// That channel's own row is hidden; it is found by the id the web app gives its link, and a row
// that is not there is simply not matched. The row is not removed with "display: none": the sidebar
// shows "More unreads" above or below the list by comparing the place of the first and last unread
// rows with the scroll position, and a removed row measures as "at the very top", which would bring
// "More unreads" up for nothing whenever there are unread reactions. So the row is emptied and
// taken out of the flow to a place that always measures as on screen: the scroll position, which
// index.tsx keeps in a CSS variable, plus a bit.
//
// The place the web app gives plugins is above its "Threads" entry; the sidebar is a flex column,
// so the order of its parts can be changed: the plugins' part goes right below "Threads".
export function sidebarCss(channelName: string): string {
    return [
        `li.SidebarChannel:has(#sidebarItem_${channelName}) {`,
        `    position: fixed; top: calc(var(${SIDEBAR_SCROLL_VAR}, 0px) + 120px);`,
        '    height: 0; min-height: 0; margin: 0; padding: 0; border: 0; overflow: hidden;',
        '    visibility: hidden; pointer-events: none;',
        '}',
        '#SidebarContainer > .sidebar--left__icons { order: 1; }',
        '#SidebarContainer > .SidebarDrafts, #SidebarContainer > #sidebar-left, #SidebarContainer > #sidebar-left ~ * { order: 2; }',
    ].join('\n');
}

// apiUrl builds a URL on this server: the web app may be served from a subpath.
export function apiUrl(basename: string | undefined, path: string): string {
    const base = (basename || '').replace(/\/+$/, '');
    return base + (path.startsWith('/') ? path : '/' + path);
}

// csrfToken reads the token the server expects in X-CSRF-Token on requests that change or post data.
export function csrfToken(cookie: string): string {
    for (const part of cookie.split(';')) {
        const [name, ...value] = part.trim().split('=');
        if (name === 'MMCSRF') {
            return value.join('=');
        }
    }
    return '';
}

// mergeItems adds a page to the list: an item that is already there is replaced in place (a
// notification is updated when more reactions come), new ones are added; newest first.
export function mergeItems(current: FeedItem[], page: FeedItem[]): FeedItem[] {
    const byId = new Map<string, FeedItem>();
    for (const item of current) {
        byId.set(item.id, item);
    }
    for (const item of page) {
        byId.set(item.id, item);
    }
    return Array.from(byId.values()).sort((a, b) => b.create_at - a.create_at || (a.id < b.id ? -1 : 1));
}

export function buildCards(items: FeedItem[], posts: Record<string, Post>): Card[] {
    return items.map((item) => {
        const post = posts[item.post_id];
        return {item, post: post && !post.delete_at ? post : undefined};
    });
}

// missingPostIds lists the posts still to load, each once.
export function missingPostIds(items: FeedItem[], posts: Record<string, Post>, asked: Set<string>): string[] {
    const ids = new Set<string>();
    for (const item of items) {
        if (!posts[item.post_id] && !asked.has(item.post_id)) {
            ids.add(item.post_id);
        }
    }
    return Array.from(ids);
}

// formatTime is the time for today's items and the date with the time for older ones.
export function formatTime(ms: number, now: number, locale?: string): string {
    const date = new Date(ms);
    const today = new Date(now);
    const sameDay = date.getFullYear() === today.getFullYear() && date.getMonth() === today.getMonth() && date.getDate() === today.getDate();
    const time = date.toLocaleTimeString(locale, {hour: '2-digit', minute: '2-digit'});
    if (sameDay) {
        return time;
    }
    return date.toLocaleDateString(locale, {day: 'numeric', month: 'short', year: date.getFullYear() === today.getFullYear() ? undefined : 'numeric'}) + ', ' + time;
}
