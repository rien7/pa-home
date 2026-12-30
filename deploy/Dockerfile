# The one image of all three: the center as it is, the relay with
# `bun relay/src/main.ts`, the push reactor with `bun center/src/push.ts`, and the
# command line with `bun center/src/cli.ts` on the center's database.
# Built from the root of the repository: docker build -f deploy/Dockerfile .
FROM oven/bun:1.4.3-alpine
WORKDIR /pa-home
COPY center/src ./center/src
COPY relay/src ./relay/src
# A new volume there is the user's from the start. No VOLUME: the relay and push would each get one too.
RUN mkdir /data && chown bun:bun /data
USER bun
ENV DATABASE_PATH=/data/center.db
EXPOSE 8787 8788
CMD ["bun", "center/src/main.ts"]
