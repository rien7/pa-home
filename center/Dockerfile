# One image: the core as it is, the push reactor with `bun src/push.ts`, and the
# command line with `bun src/cli.ts` on the core's database.
FROM oven/bun:1.4.3-alpine
WORKDIR /center
COPY src ./src
RUN mkdir /data && chown bun:bun /data
USER bun
ENV DATABASE_PATH=/data/center.db
VOLUME /data
EXPOSE 8788
CMD ["bun", "src/main.ts"]
