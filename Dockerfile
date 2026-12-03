FROM busybox:1.37.0-musl AS busybox
FROM alpine:3.23
RUN apk add --no-cache sqlite
COPY --from=busybox /bin/busybox /opt/desk/busybox
RUN mkdir -p /opt/desk/bin && /opt/desk/busybox --install -s /opt/desk/bin
ENV SQLITE_TMPDIR="/data/tmp"
ENV PATH="/opt/desk/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
CMD ["/bin/sh", "/app/start.sh"]
