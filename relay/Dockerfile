FROM oven/bun:1.4.3-alpine
WORKDIR /relay
COPY src ./src
USER bun
EXPOSE 8787
CMD ["bun", "src/main.ts"]
