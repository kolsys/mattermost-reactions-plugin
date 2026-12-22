// Builds webapp/dist/main.js. React and the other libraries the Mattermost web app already has are
// not bundled: the plugin takes them from the globals the web app exposes to plugins, so the same
// bundle runs on whatever React version the server ships (17 in v10, 19 in v12).
import {build} from 'esbuild';

const hostGlobals = {
    react: 'React',
    'react-dom': 'ReactDOM',
    'react-redux': 'ReactRedux',
    'react-router-dom': 'ReactRouterDom',
};

const useHostGlobals = {
    name: 'host-globals',
    setup(b) {
        const filter = new RegExp('^(' + Object.keys(hostGlobals).join('|') + ')$');
        b.onResolve({filter}, (args) => ({path: args.path, namespace: 'host-global'}));
        b.onLoad({filter: /.*/, namespace: 'host-global'}, (args) => ({
            contents: `module.exports = window.${hostGlobals[args.path]};`,
            loader: 'js',
        }));
    },
};

if (process.argv.includes('--test')) {
    // the tests cover the modules that do not touch React or the DOM
    await build({
        entryPoints: ['src/feed.test.ts'],
        bundle: true,
        platform: 'node',
        format: 'cjs',
        outfile: 'dist-test/feed.test.cjs',
    });
} else {
    const debug = process.argv.includes('--debug');
    await build({
        entryPoints: ['src/index.tsx'],
        bundle: true,
        format: 'iife',
        target: 'es2019',
        jsx: 'transform', // React.createElement: works with every React version
        minify: !debug,
        sourcemap: debug ? 'inline' : false,
        outfile: 'dist/main.js',
        plugins: [useHostGlobals],
    });
}
