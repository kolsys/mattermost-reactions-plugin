import React, {useCallback, useEffect, useRef, useState} from 'react';
import {useSelector} from 'react-redux';
import {Link} from 'react-router-dom';

import {fetchFeed, fetchPosts} from '../client';
import {buildCards, formatTime, mergeItems, missingPostIds} from '../feed';
import type {Card, FeedItem, Post} from '../feed';

// Dispatched on window when the direct channel with the bot gets or changes a post.
export const FEED_CHANGED = 'reactions-feed-changed';

type Props = {
    // 'page' is the plugin's own page, which the web app shows without the channel sidebar, so it
    // gets a title and a link back; 'panel' is the right-hand sidebar, which has its own header.
    mode: 'page' | 'panel';
};

const muted = 'rgba(var(--center-channel-color-rgb), 0.64)';
const border = '1px solid rgba(var(--center-channel-color-rgb), 0.12)';

// Renders text the way a post is rendered: Markdown, mentions, emoji (custom ones included).
function Formatted({text}: {text: string}) {
    const html = window.PostUtils.formatText(text, {atMentions: true, mentionHighlight: false});
    return <>{window.PostUtils.messageHtmlToComponent(html, {mentionHighlight: false}) as React.ReactNode}</>;
}

function FeedCard({card, channelName}: {card: Card; channelName: string}) {
    const {item, post} = card;
    return (
        <Link
            to={'/_redirect/pl/' + item.post_id}
            style={{display: 'block', padding: '12px 16px', borderBottom: border, color: 'inherit', textDecoration: 'none'}}
        >
            <div style={{display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 12, color: muted}}>
                <span style={{overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'}}>{channelName}</span>
                <span style={{flexShrink: 0}}>{formatTime(item.update_at || item.create_at, Date.now())}</span>
            </div>
            <div style={{margin: '4px 0'}}>
                <Formatted text={item.message}/>
            </div>
            <div style={{maxHeight: 84, overflow: 'hidden', paddingLeft: 10, borderLeft: '3px solid rgba(var(--center-channel-color-rgb), 0.16)', color: muted}}>
                {post ? <Formatted text={post.message}/> : 'The message is deleted or not available to you.'}
            </div>
        </Link>
    );
}

export default function Feed({mode}: Props) {
    const [items, setItems] = useState<FeedItem[]>([]);
    const [posts, setPosts] = useState<Record<string, Post>>({});
    const [nextPage, setNextPage] = useState(0);
    const [hasMore, setHasMore] = useState(false);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const askedPosts = useRef(new Set<string>());
    const alive = useRef(true);

    const channels = useSelector((state: any) => state.entities.channels.channels) || {};
    const teamName = useSelector((state: any) => {
        const teams = state.entities.teams;
        return teams.teams[teams.currentTeamId]?.name || '';
    });

    // Loads one page of the feed and the posts its items point to. Page 0 is also what a refresh
    // loads: it brings the new notifications and the changed text of the recent ones.
    const load = useCallback(async (page: number) => {
        setLoading(true);
        setError('');
        try {
            const feed = await fetchFeed(page);
            if (!alive.current) {
                return;
            }
            setItems((current) => mergeItems(current, feed.items));
            if (page >= nextPage) {
                setNextPage(page + 1);
                setHasMore(feed.has_more);
            }

            // marked as asked only after the request went through, so a failed one is retried
            const ids = missingPostIds(feed.items, {}, askedPosts.current);
            const loaded = await fetchPosts(ids);
            ids.forEach((id) => askedPosts.current.add(id));
            if (!alive.current) {
                return;
            }
            setPosts((current) => {
                const next = {...current};
                for (const post of loaded) {
                    next[post.id] = post;
                }
                return next;
            });
        } catch (e) {
            if (alive.current) {
                setError('Could not load the reactions.');
            }
        } finally {
            if (alive.current) {
                setLoading(false);
            }
        }
    }, [nextPage]);

    useEffect(() => {
        alive.current = true;
        load(0);
        return () => {
            alive.current = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        const refresh = () => load(0);
        window.addEventListener(FEED_CHANGED, refresh);
        return () => window.removeEventListener(FEED_CHANGED, refresh);
    }, [load]);

    const cards = buildCards(items, posts);
    const channelName = (post?: Post) => {
        const channel = post && channels[post.channel_id];
        if (!channel) {
            return '';
        }
        return channel.type === 'D' || channel.type === 'G' ? 'Direct message' : channel.display_name;
    };

    return (
        <div style={{height: '100%', overflowY: 'auto', background: 'var(--center-channel-bg)', color: 'var(--center-channel-color)'}}>
            {mode === 'page' &&
                <div style={{display: 'flex', alignItems: 'baseline', gap: 16, padding: '16px 16px 12px', borderBottom: border}}>
                    <h2 style={{margin: 0, fontSize: 20}}>{'Reactions'}</h2>
                    <Link to={'/' + teamName}>{'Back to channels'}</Link>
                </div>
            }
            <div style={{maxWidth: mode === 'page' ? 800 : undefined}}>
                {cards.map((card) => (
                    <FeedCard
                        key={card.item.id}
                        card={card}
                        channelName={channelName(card.post)}
                    />
                ))}
                {!loading && !error && cards.length === 0 &&
                    <div style={{padding: 24, color: muted}}>{'No reactions to your messages yet.'}</div>
                }
                {error &&
                    <div style={{padding: 16}}>
                        {error + ' '}
                        <a onClick={() => load(0)}>{'Try again'}</a>
                    </div>
                }
                {loading && <div style={{padding: 16, color: muted}}>{'Loading…'}</div>}
                {!loading && hasMore &&
                    <div style={{padding: 16}}>
                        <a onClick={() => load(nextPage)}>{'Show earlier'}</a>
                    </div>
                }
            </div>
        </div>
    );
}
