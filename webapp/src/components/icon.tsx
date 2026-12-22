import React from 'react';

// The shapes of the bot's avatar (assets/icon.svg): megaphone body, its opening, the handle and
// the three rays.
const BODY = 'm354.2721,165.453c-44.399,-67.074 -105.822,-117.573 -129.834,-101.678c-2.905,1.923 -5.123,4.737 -6.711,8.304c-0.117,0.19 -0.231,0.383 -0.336,0.591c-16.442,32.736 -165.25,189.545 -199.864,223.009c-3.957,3.826 -6.691,8.731 -7.841,14.113c-3.141,14.703 -6.169,45.422 13.231,74.728c19.539,29.518 49.978,38.597 65.006,41.348c5.346,0.979 10.851,0.388 15.856,-1.729c43.952,-18.591 246.136,-93.953 282.547,-96.289c1.1,-0.071 2.156,-0.212 3.175,-0.406c2.846,-0.368 5.411,-1.271 7.65,-2.754c1.19,-0.788 2.261,-1.73 3.226,-2.806c2.052,-2.034 3.6,-4.48 4.593,-7.18c-0.284,0.486 -0.605,0.924 -0.947,1.334c11.177,-26.161 -10.9,-91.893 -49.751,-150.585z';
const OPENING = 'm341.246,173.821c38.761,58.556 59.99,124.085 40.994,136.66c-18.997,12.575 -71.026,-32.566 -109.787,-91.122s-59.99,-124.085 -40.994,-136.66s71.025,32.565 109.787,91.122z';
const HANDLE = 'm184.433,484.431l-12.195,8.072c-11.469,7.592 -26.92,4.449 -34.512,-7.02l-48.892,-73.86c-7.592,-11.469 -4.449,-26.92 7.02,-34.512l12.195,-8.072c11.469,-7.592 26.92,-4.449 34.512,7.02l48.892,73.86c7.591,11.469 4.449,26.921 -7.02,34.512z';
const RAYS = 'm393.301,130.912l74.018,-73.312c3.143,-3.113 8.341,-2.601 10.816,1.064l17.075,25.279c2.352,3.482 1.16,8.235 -2.557,10.195l-91.093,48.032c-3.186,1.68 -7.126,0.692 -9.142,-2.293c-1.898,-2.811 -1.528,-6.577 0.883,-8.965zm12.241,62.958c0.575,2.808 3.171,4.732 6.025,4.466l81.588,-7.616c3.329,-0.311 5.651,-3.443 4.98,-6.719l-4.868,-23.78c-0.706,-3.448 -4.372,-5.405 -7.63,-4.072l-76.72,31.397c-2.499,1.022 -3.917,3.678 -3.375,6.324zm-60.917,-86.577c2.392,1.579 5.589,1.104 7.418,-1.102l52.306,-63.077c2.134,-2.574 1.561,-6.43 -1.229,-8.272l-20.257,-13.373c-2.937,-1.939 -6.914,-0.73 -8.274,2.516l-32.048,76.45c-1.046,2.489 -0.17,5.37 2.084,6.858z';

const BEHIND_BODY = 'reactions-plugin-icon-behind-body';
const SHAPE = 'reactions-plugin-icon-shape';
const BOX = {x: -12, y: -12, width: 536, height: 536};

// The avatar as a one-colour line icon, for the sidebar: the same contours, in the text colour,
// like the web app's own sidebar icons.
//
// The contours are drawn into a mask and the colour is laid through it in one piece: sidebar text
// is semi-transparent, and lines drawn one over another would show darker where they cross. The
// handle is behind the body, so the part of its outline that the body covers is left out.
export default function ReactionsIcon({size = 18}: {size?: number}) {
    const line = {fill: 'none', stroke: 'white', strokeWidth: 34, strokeLinejoin: 'round' as const};
    return (
        <svg
            width={size}
            height={size}
            viewBox='-12 -12 536 536'
            aria-hidden='true'
        >
            <mask
                id={BEHIND_BODY}
                maskUnits='userSpaceOnUse'
                {...BOX}
            >
                <rect
                    {...BOX}
                    fill='white'
                />
                <path
                    d={BODY}
                    fill='black'
                    stroke='black'
                    strokeWidth='34'
                />
            </mask>
            <mask
                id={SHAPE}
                maskUnits='userSpaceOnUse'
                {...BOX}
            >
                <path
                    d={HANDLE}
                    mask={`url(#${BEHIND_BODY})`}
                    {...line}
                />
                <path
                    d={BODY}
                    {...line}
                />
                <path
                    d={OPENING}
                    {...line}
                />
                <path
                    d={RAYS}
                    fill='white'
                />
            </mask>
            <rect
                {...BOX}
                fill='currentColor'
                mask={`url(#${SHAPE})`}
            />
        </svg>
    );
}
