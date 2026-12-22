import React from 'react';
import {useSelector} from 'react-redux';
import {Link} from 'react-router-dom';

import {useBotChannel} from '../bot_channel';
import {getBotUsername} from '../client';

// The icon of the entry, from the web app's icon font: one colour, themed, like the icons of its own
// sidebar entries. (The bot keeps its coloured avatar, which the mobile apps show.)
export function ReactionsIcon({size = 18}: {size?: number}) {
    return (
        <i
            className='icon-bullhorn-outline'
            style={{display: 'inline-flex', margin: '0 -0.2em', fontSize: size, lineHeight: 1}}   // the icon font pads its glyphs by 0.2em
        />
    );
}

// The "Reactions" entry of the channel sidebar. It opens the direct channel with the bot, whose own
// row is hidden (see sidebarCss), and shows that channel's unread count. It uses the markup and the
// classes of the web app's "Threads" entry to look and behave the same.
export default function SidebarLink() {
    const teamName = useSelector((state: any) => {
        const teams = state.entities.teams;
        return teams.teams[teams.currentTeamId]?.name || '';
    });
    const {open, unread} = useBotChannel();
    const botUsername = getBotUsername();
    if (!teamName || !botUsername) {
        return null;
    }
    return (
        <ul className='SidebarGlobalThreads NavGroupContent nav nav-pills__container'>
            <li className={'SidebarChannel' + (open ? ' active' : '') + (unread ? ' unread' : '')}>
                <Link
                    to={`/${teamName}/messages/@${botUsername}`}
                    draggable='false'
                    className={'SidebarLink sidebar-item' + (unread ? ' unread-title' : '')}
                >
                    <span className='icon'>
                        <ReactionsIcon/>
                    </span>
                    <div className='SidebarChannelLinkLabel_wrapper'>
                        <span className='SidebarChannelLinkLabel sidebar-item__name'>{'Reactions'}</span>
                    </div>
                    {unread > 0 && <span className='badge'>{unread}</span>}
                </Link>
            </li>
        </ul>
    );
}
