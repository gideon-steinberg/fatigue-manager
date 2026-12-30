FROM mcr.microsoft.com/playwright:v1.66.1-noble

ENV TZ=Pacific/Auckland
WORKDIR /e2e

COPY package.json tsconfig.json ./
RUN npm install --no-audit --no-fund

COPY playwright.config.ts ./
COPY fixtures ./fixtures
COPY specs ./specs

CMD ["npx", "playwright", "test"]
