# social-svc image, small alpine base on Node 22
FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
COPY model ./model
ENV NODE_ENV=production PORT=3000
EXPOSE 3000
# run as the built in non-root user
USER node
CMD ["node", "src/server.js"]
