import assert from 'node:assert/strict';
import {test} from 'node:test';

import {apiUrl, buildCards, csrfToken, directChannelName, formatTime, mergeItems, missingPostIds, sidebarCss} from './feed';
import type {FeedItem, Post} from './feed';

const item = (id: string, postId: string, createAt: number, message = 'm'): FeedItem => ({id, post_id: postId, message, create_at: createAt, update_at: createAt});

test('directChannelName orders the two ids like the server does', () => {
    assert.equal(directChannelName('bbb', 'aaa'), 'aaa__bbb');
    assert.equal(directChannelName('aaa', 'bbb'), 'aaa__bbb');
});

test('sidebarCss hides the row of that channel only and moves the plugin part below Threads', () => {
    const css = sidebarCss('aaa__bbb');
    assert.ok(css.includes('li.SidebarChannel:has(#sidebarItem_aaa__bbb) {'));
    assert.ok(!css.includes('display: none'), 'a removed row would bring "More unreads" up');
    assert.ok(!css.includes('sidebarItem_threads'));
    assert.ok(css.includes('.sidebar--left__icons { order: 1; }'));
});

test('apiUrl honours the subpath the web app is served from', () => {
    assert.equal(apiUrl(undefined, '/api/v4/posts/ids'), '/api/v4/posts/ids');
    assert.equal(apiUrl('', 'plugins/x/api/v1/feed'), '/plugins/x/api/v1/feed');
    assert.equal(apiUrl('/chat', '/api/v4/posts/ids'), '/chat/api/v4/posts/ids');
    assert.equal(apiUrl('/chat/', '/api/v4/posts/ids'), '/chat/api/v4/posts/ids');
});

test('csrfToken finds the token among other cookies', () => {
    assert.equal(csrfToken('MMUSERID=abc; MMCSRF=tok=en; other=1'), 'tok=en');
    assert.equal(csrfToken('MMUSERID=abc'), '');
    assert.equal(csrfToken(''), '');
});

test('mergeItems replaces an updated notification and keeps newest first', () => {
    const current = [item('b', 'p2', 20, 'old text'), item('a', 'p1', 10)];
    const merged = mergeItems(current, [item('c', 'p3', 30), item('b', 'p2', 20, 'new text')]);
    assert.deepEqual(merged.map((i) => i.id), ['c', 'b', 'a']);
    assert.equal(merged[1].message, 'new text');
    assert.deepEqual(current.map((i) => i.id), ['b', 'a'], 'the input is not changed');
});

test('mergeItems adds an older page after the newer one', () => {
    const merged = mergeItems([item('c', 'p3', 30), item('b', 'p2', 20)], [item('a', 'p1', 10)]);
    assert.deepEqual(merged.map((i) => i.id), ['c', 'b', 'a']);
});

test('buildCards leaves out posts that are deleted or not loaded', () => {
    const posts: Record<string, Post> = {
        p1: {id: 'p1', channel_id: 'c', message: 'hello'},
        p2: {id: 'p2', channel_id: 'c', message: 'gone', delete_at: 5},
    };
    const cards = buildCards([item('a', 'p1', 10), item('b', 'p2', 20), item('c', 'p3', 30)], posts);
    assert.equal(cards[0].post?.message, 'hello');
    assert.equal(cards[1].post, undefined);
    assert.equal(cards[2].post, undefined);
});

test('missingPostIds asks for each post once', () => {
    const posts: Record<string, Post> = {p1: {id: 'p1', channel_id: 'c', message: 'hello'}};
    const items = [item('a', 'p1', 10), item('b', 'p2', 20), item('c', 'p2', 30), item('d', 'p3', 40)];
    assert.deepEqual(missingPostIds(items, posts, new Set(['p3'])), ['p2']);
});

test('formatTime shows the date only for other days', () => {
    const now = new Date(2026, 11, 22, 18, 0).getTime();
    assert.equal(formatTime(new Date(2026, 11, 22, 9, 5).getTime(), now, 'en-GB'), '09:05');
    assert.equal(formatTime(new Date(2026, 11, 20, 9, 5).getTime(), now, 'en-GB'), '20 Dec, 09:05');
    assert.equal(formatTime(new Date(2025, 11, 20, 9, 5).getTime(), now, 'en-GB'), '20 Dec 2025, 09:05');
});
