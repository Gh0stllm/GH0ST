# GH0ST homepage

The homepage at [gh0st.fyi](https://gh0st.fyi/) features Wallet and a searchable directory. Each entry in `catalog.cjs` provides the public destination and three illustrated steps. The original observatory is served at [/observatory](https://gh0st.fyi/observatory).

Run `node website-overhaul/home-refresh/build.cjs` from the repository root. This builds the four public files in `dist/` using the wallet's existing logo. Fonts and the theme preference come from the wallet page. The Netlify release script in `ops/` overlays the four files on the existing deployment and verifies the published site against the preview.
