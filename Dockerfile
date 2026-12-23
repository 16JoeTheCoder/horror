# 1. Client bundle
FROM node:22-alpine AS client
WORKDIR /app/client
COPY client/package.json client/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY shared /app/shared
COPY client ./
RUN npm run build

# 2. Server binary. Same Debian release as the runtime stage, so glibc matches.
FROM rust:1-slim-bookworm AS server
WORKDIR /app/server
COPY server/Cargo.toml server/Cargo.lock ./
# Compile dependencies in their own layer; source edits then rebuild in seconds.
RUN mkdir src && echo 'fn main() {}' > src/main.rs && touch src/lib.rs && cargo build --release --locked && rm -rf src
COPY shared /app/shared
COPY server/src ./src
RUN touch src/main.rs src/lib.rs && cargo build --release --locked

# 3. Runtime
FROM debian:bookworm-slim
RUN useradd --system --no-create-home horror
WORKDIR /app
# A new volume takes over the owner of this folder.
RUN mkdir data && chown horror data
COPY --from=server /app/server/target/release/horror-server ./
COPY --from=client /app/client/dist ./client/dist
USER horror
ENV PORT=2567 STATIC_DIR=/app/client/dist
EXPOSE 2567
CMD ["./horror-server"]
