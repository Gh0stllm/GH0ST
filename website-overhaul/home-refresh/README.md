# GH0ST homepage

The homepage at [gh0st.fyi](https://gh0st.fyi/) opens with an interactive project atlas. Wallet has a featured product section and its own page at [/wallet/](https://gh0st.fyi/wallet/). Each entry in `catalog.cjs` provides the public destination and three illustrated steps. The original observatory is served at [/observatory](https://gh0st.fyi/observatory).

Run `node website-overhaul/home-refresh/build.cjs` from the repository root. This builds the four public files in `dist/` using the wallet's existing logo. The homepage shares the wallet's fonts and stores its own appearance and motion preferences. The Netlify release script in `ops/` overlays the four files on the existing deployment and verifies the published site against the preview.
