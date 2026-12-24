FROM node:24-slim
WORKDIR /app
COPY package.json LICENSE ./
COPY shared shared
COPY server server
COPY web web
RUN mkdir /data && chown node /data
USER node
ENV HOST=0.0.0.0 PORT=4600 OFFCAM_DATA=/data
VOLUME /data
EXPOSE 4600
CMD ["node", "--disable-warning=ExperimentalWarning", "server/index.js"]
