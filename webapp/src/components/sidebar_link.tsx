import React from 'react';
import {useSelector} from 'react-redux';
import {Link} from 'react-router-dom';

import manifest from '../manifest';

export function ReactionsIcon({size = 18}: {size?: number}) {
    return (
        <svg
            width={size}
            height={size}
            viewBox='0 0 24 24'
            fill='none'
            stroke='currentColor'
            strokeWidth='1.8'
            strokeLinecap='round'
            aria-hidden='true'
        >
            <circle
                cx='12'
                cy='12'
                r='9'
            />
            <path d='M8.5 14.5c.9 1.2 2.1 1.8 3.5 1.8s2.6-.6 3.5-1.8'/>
            <path d='M9 10h.01M15 10h.01'/>
        </svg>
    );
}

// The entry at the top of the channel sidebar, leading to the plugin's page.
export default function SidebarLink() {
    const teamName = useSelector((state: any) => {
        const teams = state.entities.teams;
        return teams.teams[teams.currentTeamId]?.name || '';
    });
    if (!teamName) {
        return null;
    }
    return (
        <Link
            to={`/${teamName}/${manifest.id}/feed`}
            style={{display: 'flex', alignItems: 'center', gap: 8, padding: '6px 16px 6px 18px', fontSize: 14, color: 'rgba(var(--sidebar-text-rgb), 0.72)', textDecoration: 'none'}}
        >
            <ReactionsIcon/>
            <span>{'Reactions'}</span>
        </Link>
    );
}
