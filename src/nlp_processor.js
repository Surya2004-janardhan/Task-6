const Groq = require("groq-sdk");
const winston = require("winston");

const logger = winston.createLogger({
  level: "info",
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json(),
  ),
  transports: [new winston.transports.Console()],
});

function createNlpProcessor(taskType = "sentiment_analysis") {
  if (
    !["sentiment_analysis", "summarization", "entity_extraction"].includes(
      taskType,
    )
  ) {
    throw new Error(`Unsupported NLP task type: ${taskType}`);
  }

  const client = new Groq({
    apiKey: process.env.GROQ_API_KEY,
  });

  logger.info(`Initialized NLP Processor for task: ${taskType}`);

  async function process(text) {
    if (!text || typeof text !== "string" || text.trim().length === 0) {
      throw new Error("Invalid text input: must be a non-empty string");
    }

    if (text.length > 10000) {
      // Arbitrary limit
      throw new Error("Text too long: maximum 10000 characters");
    }

    try {
      let prompt;
      switch (taskType) {
        case "sentiment_analysis":
          prompt = `Analyze the sentiment of the following text. Respond with only: positive, negative, or neutral.\n\nText: ${text}`;
          break;
        case "summarization":
          prompt = `Summarize the following text in 2-3 sentences.\n\nText: ${text}`;
          break;
        case "entity_extraction":
          prompt = `Extract named entities from the following text. Respond with a JSON array of objects, each with 'name' and 'type' (e.g., PERSON, ORG, LOC).\n\nText: ${text}`;
          break;
      }

      const chatCompletion = await this.client.chat.completions.create({
        messages: [{ role: "user", content: prompt }],
        model: "llama3-8b-8192", // Free tier model
        temperature: 0.1,
      });

      const response = chatCompletion.choices[0]?.message?.content?.trim();
      if (!response) {
        throw new Error("No response from Groq API");
      }

      let processedData;
      switch (taskType) {
        case "sentiment_analysis":
          const sentiment = response.toLowerCase();
          if (!["positive", "negative", "neutral"].includes(sentiment)) {
            throw new Error(`Invalid sentiment response: ${response}`);
          }
          processedData = { sentiment, score: 0.8 }; // Placeholder score
          break;
        case "summarization":
          processedData = { summary: response };
          break;
        case "entity_extraction":
          try {
            const entities = JSON.parse(response);
            processedData = { entities };
          } catch (e) {
            throw new Error(`Invalid JSON response for entities: ${response}`);
          }
          break;
      }

      logger.info(`Processed text with task ${taskType}`);
      return processedData;
    } catch (error) {
      logger.error(`Error processing text: ${error.message}`, { error });
      throw error;
    }
  }

  return {
    process,
  };
}

module.exports = createNlpProcessor;
