# The one image of all three: the hub as it is, the relay with
# `bun relay/src/main.ts`, the push reactor with `bun hub/src/push.ts`, and the
# command line with `bun hub/src/cli.ts` on the hub's database.
# Built from the root of the repository: docker build -f deploy/Dockerfile .
FROM oven/bun:1.4.3-alpine
WORKDIR /pa-home
COPY hub/src ./hub/src
COPY relay/src ./relay/src
# A new volume there is the user's from the start. No VOLUME: the relay and push would each get one too.
RUN mkdir /data && chown bun:bun /data
USER bun
ENV DATABASE_PATH=/data/hub.db
EXPOSE 8787 8788
CMD ["bun", "hub/src/main.ts"]
