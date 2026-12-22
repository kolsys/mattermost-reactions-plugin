import React, {useCallback, useEffect, useRef, useState} from 'react';
import {useSelector} from 'react-redux';
import {Link} from 'react-router-dom';

import {fetchFeed, fetchPosts, getBotUserId, markRead} from '../client';
import {apiUrl, buildCards, formatTime, mergeItems, missingPostIds, notificationEmojis, reactionCounts, whoReacted} from '../feed';
import type {Card, FeedItem, Post} from '../feed';

// Dispatched on window when the direct channel with the bot gets or changes a post.
export const FEED_CHANGED = 'reactions-feed-changed';

const muted = 'rgba(var(--center-channel-color-rgb), 0.64)';
const border = '1px solid rgba(var(--center-channel-color-rgb), 0.12)';

// Renders text the way a post is rendered: Markdown, mentions, emoji (custom ones included).
function Formatted({text}: {text: string}) {
    const html = window.PostUtils.formatText(text, {atMentions: true, mentionHighlight: false});
    return <>{window.PostUtils.messageHtmlToComponent(html, {mentionHighlight: false}) as React.ReactNode}</>;
}

const pill = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 4,
    height: 24,
    padding: '0 8px',
    borderRadius: 12,
    fontSize: 12,
    background: 'rgba(var(--center-channel-color-rgb), 0.08)',
};

// One notification, laid out as the message that got the reactions: a line saying who reacted and
// where, then the message with the reaction's emoji large in the place of an avatar, its author
// and time, its text and its reactions with their counts.
// The card is not a link as a whole: the texts inside have links of their own (mentions, URLs).
function FeedCard({card, channel, author, to}: {card: Card; channel?: {name: string; direct: boolean; to: string}; author: string; to: string}) {
    const {item, post} = card;
    const who = whoReacted(item.message);
    const fromNotification = notificationEmojis(item.message);
    const live = reactionCounts(post && post.metadata && post.metadata.reactions);
    const emojis = live.length ? live : fromNotification;
    const main = fromNotification.length ? fromNotification[0] : emojis[0];
    return (
        <div
            data-testid='reactions-card'
            style={{margin: '12px 20px', padding: '10px 16px 12px', border, borderRadius: 8}}
        >
            <div style={{display: 'flex', gap: 12, fontSize: 13, color: muted}}>
                <span
                    className='reactions-plugin-inline'
                    style={{minWidth: 0}}
                >
                    {who ? <Formatted text={who}/> : <Formatted text={item.message.split('\n')[0]}/>}
                    {who && (channel && !channel.direct ? ' reacted in ' : ' reacted to your message')}
                    {who && channel && !channel.direct && <Link to={channel.to}>{channel.name}</Link>}
                </span>
                <span style={{marginLeft: 'auto', flexShrink: 0, whiteSpace: 'nowrap'}}>
                    {formatTime(item.update_at || item.create_at, Date.now())}
                </span>
            </div>
            <div style={{display: 'flex', gap: 12, marginTop: 8}}>
                <div
                    className='reactions-plugin-emoji'
                    style={{flexShrink: 0, width: 36, height: 36}}
                >
                    {main && <Formatted text={`:${main.name}:`}/>}
                </div>
                <div style={{minWidth: 0, flexGrow: 1}}>
                    {post ? (
                        <>
                            <div>
                                <strong>{author}</strong>
                                <span style={{marginLeft: 8, fontSize: 12, color: muted}}>{post.create_at ? formatTime(post.create_at, Date.now()) : ''}</span>
                            </div>
                            <div style={{maxHeight: 132, overflow: 'hidden'}}>
                                <Formatted text={post.message}/>
                            </div>
                        </>
                    ) : (
                        <div style={{color: muted}}>{'The message is deleted or not available to you.'}</div>
                    )}
                    <div style={{display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 6}}>
                        {emojis.map((emoji) => (
                            <span
                                key={emoji.name}
                                className='reactions-plugin-pill'
                                style={pill}
                            >
                                <Formatted text={`:${emoji.name}:`}/>
                                <span>{emoji.count}</span>
                            </span>
                        ))}
                        <Link
                            to={to}
                            style={{marginLeft: emojis.length ? 6 : 0, fontSize: 12}}
                        >
                            {'View message'}
                        </Link>
                    </div>
                </div>
            </div>
        </div>
    );
}

// What is loaded: the notifications together with the messages they are about.
type Loaded = {
    items: FeedItem[];
    posts: Record<string, Post>;
    asked: Set<string>; // messages already asked for; the ones not in posts are deleted or out of reach
    nextPage: number;
    hasMore: boolean;
};

// What the list showed last time. Opening it again shows this at once and refreshes it behind.
let lastLoaded: Loaded | null = null;

export function forgetFeed(): void {
    lastLoaded = null;
}

export default function Feed() {
    const [data, setData] = useState<Loaded | null>(lastLoaded);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const latest = useRef(data);
    latest.current = data;
    const alive = useRef(true);
    const scroller = useRef<HTMLDivElement>(null);
    const listEnd = useRef<HTMLDivElement>(null);

    const channels = useSelector((state: any) => state.entities.channels.channels) || {};
    const teams = useSelector((state: any) => state.entities.teams);
    const me = useSelector((state: any) => state.entities.users.profiles[state.entities.users.currentUserId]);

    // Loads one page of the feed and the messages its items point to, and shows them in one go:
    // a notification is not put on screen before its message is there, so the cards do not change
    // size after they appear. Page 0 is also what a refresh loads: it brings the new notifications
    // and the changed text of the recent ones.
    const load = useCallback(async (page: number) => {
        setBusy(true);
        setError('');
        try {
            const feed = await fetchFeed(page);
            const known = latest.current;
            const ids = missingPostIds(feed.items, known ? known.posts : {}, known ? known.asked : new Set());
            const loaded = await fetchPosts(ids);
            if (!alive.current) {
                return;
            }

            const base = latest.current || {items: [], posts: {}, asked: new Set<string>(), nextPage: 0, hasMore: false};
            const posts = {...base.posts};
            for (const post of loaded) {
                posts[post.id] = post;
            }
            const asked = new Set(base.asked);
            ids.forEach((id) => asked.add(id));
            const further = page >= base.nextPage;
            const next: Loaded = {
                items: mergeItems(base.items, feed.items),
                posts,
                asked,
                nextPage: further ? page + 1 : base.nextPage,
                hasMore: further ? feed.has_more : base.hasMore,
            };
            lastLoaded = next;
            latest.current = next;
            setData(next);

            // The list is on screen: the notifications are seen, as if the bot's channel were open.
            markRead(feed.channel_id).catch(() => undefined);
        } catch (e) {
            if (alive.current) {
                setError('Could not load the reactions.');
            }
        } finally {
            if (alive.current) {
                setBusy(false);
            }
        }
    }, []);

    useEffect(() => {
        alive.current = true;
        load(0);
        const refresh = () => load(0);
        window.addEventListener(FEED_CHANGED, refresh);
        return () => {
            alive.current = false;
            window.removeEventListener(FEED_CHANGED, refresh);
        };
    }, [load]);

    // Earlier notifications load by themselves when the end of the list comes near, also when the
    // first page does not fill the screen.
    const nextPage = data && data.hasMore ? data.nextPage : -1;
    useEffect(() => {
        const end = listEnd.current;
        if (nextPage < 0 || busy || !end || typeof IntersectionObserver === 'undefined') {
            return undefined;
        }
        const observer = new IntersectionObserver((entries) => {
            if (entries.some((entry) => entry.isIntersecting)) {
                load(nextPage);
            }
        }, {root: scroller.current, rootMargin: '400px'});
        observer.observe(end);
        return () => observer.disconnect();
    }, [nextPage, busy, load]);

    const cards = data ? buildCards(data.items, data.posts) : [];
    // The team a message belongs to: the one of its channel, or the current one for direct messages.
    const teamOf = (post?: Post) => {
        const channel = post && channels[post.channel_id];
        return teams.teams[(channel && channel.team_id) || teams.currentTeamId] || teams.teams[teams.currentTeamId];
    };
    const channelOf = (post?: Post) => {
        const channel = post && channels[post.channel_id];
        if (!channel) {
            return undefined;
        }
        const direct = channel.type === 'D' || channel.type === 'G';
        const team = teamOf(post);
        return {name: channel.display_name, direct, to: team && !direct ? `/${team.name}/channels/${channel.name}` : ''};
    };
    // The link stays inside the team, where the web app shows the message without rebuilding the
    // screen. (The team-less /_redirect/pl/ form is handled at the top of the app and reloads it.)
    const linkTo = (card: Card) => {
        const team = teamOf(card.post);
        return team ? `/${team.name}/pl/${card.item.post_id}` : '/_redirect/pl/' + card.item.post_id;
    };
    // The messages are the user's own.
    const author = me ? ([me.first_name, me.last_name].filter(Boolean).join(' ') || me.nickname || me.username) : '';

    return (
        <div
            ref={scroller}
            style={{height: '100%', overflowY: 'auto', textAlign: 'left', background: 'var(--center-channel-bg)', color: 'var(--center-channel-color)'}}
        >
            <div style={{display: 'flex', alignItems: 'center', gap: 10, height: 56, padding: '0 20px', borderBottom: border}}>
                <img
                    src={apiUrl(window.basename, `/api/v4/users/${getBotUserId()}/image`)}
                    width={28}
                    height={28}
                    alt=''
                    style={{borderRadius: '50%'}}
                />
                <h2 style={{margin: 0, fontSize: 18, fontWeight: 600}}>{'Reactions'}</h2>
            </div>
            <div>
                {cards.map((card) => (
                    <FeedCard
                        key={card.item.id}
                        card={card}
                        channel={channelOf(card.post)}
                        author={author}
                        to={linkTo(card)}
                    />
                ))}
                {data && !error && cards.length === 0 &&
                    <div style={{padding: 24, color: muted}}>{'No reactions to your messages yet.'}</div>
                }
                {error &&
                    <div style={{padding: 16}}>
                        {error + ' '}
                        <a onClick={() => load(0)}>{'Try again'}</a>
                    </div>
                }
                {!data && !error && <div style={{padding: 16, color: muted}}>{'Loading…'}</div>}
                {nextPage >= 0 &&
                    <div
                        ref={listEnd}
                        style={{padding: 16, minHeight: 20, color: muted}}
                    >
                        {busy ? 'Loading…' : ''}
                    </div>
                }
            </div>
        </div>
    );
}
