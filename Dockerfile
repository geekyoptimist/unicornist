# Works on any Docker host (Hugging Face Spaces, Koyeb, etc). Serves the site and the rooms server.
FROM node:22-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --include=dev
COPY . .
RUN npm run build
ENV PORT=7860
EXPOSE 7860
CMD ["npm", "start"]
