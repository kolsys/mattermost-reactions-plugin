import React from 'react';
import {useSelector} from 'react-redux';
import {Link} from 'react-router-dom';

import {useBotChannel} from '../bot_channel';
import {getBotUsername} from '../client';

import ReactionsIcon from './icon';

// The "Reactions" entry of the channel sidebar. It opens the direct channel with the bot, whose own
// row is hidden (see sidebarCss), and shows that channel's unread count. It uses the markup and the
// classes of the web app's "Threads" entry to look and behave the same.
export default function SidebarLink() {
    const teamName = useSelector((state: any) => {
        const teams = state.entities.teams;
        return teams.teams[teams.currentTeamId]?.name || '';
    });
    const {enabled, open, unread} = useBotChannel();
    const botUsername = getBotUsername();
    if (!enabled || !teamName || !botUsername) {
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
