require("dotenv").config();
const amqp = require("amqplib");
const { v4: uuidv4 } = require("uuid");
const winston = require("winston");
const createNlpProcessor = require("./nlp_processor");

const logger = winston.createLogger({
  level: "info",
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json(),
  ),
  transports: [new winston.transports.Console()],
});

function createTextProcessorService() {
  let connection = null;
  let channel = null;
  let nlpProcessor = null;

  async function init() {
    try {
      connection = await amqp.connect({
        hostname: process.env.RABBITMQ_HOST || "rabbitmq",
        port: process.env.RABBITMQ_PORT || 5672,
        username: process.env.RABBITMQ_USER || "guest",
        password: process.env.RABBITMQ_PASS || "guest",
      });
      channel = await connection.createChannel();

      // Declare queues
      await channel.assertQueue("text_dead_letter_queue", {
        durable: true,
      });
      await channel.assertQueue("text_input_queue", {
        durable: true,
        arguments: {
          "x-dead-letter-exchange": "",
          "x-dead-letter-routing-key": "text_dead_letter_queue",
        },
      });
      await channel.assertQueue("text_output_queue", { durable: true });

      nlpProcessor = createNlpProcessor(
        process.env.NLP_TASK || "sentiment_analysis",
        process.env.GROQ_API_KEY,
      );

      logger.info("TextProcessorService initialized and queues declared.");
    } catch (error) {
      logger.error("Failed to initialize TextProcessorService", {
        error: error.message,
      });
      throw error;
    }
  }

  async function onMessage(msg) {
    const body = msg.content.toString();
    let message;
    try {
      message = JSON.parse(body);
    } catch (e) {
      logger.error(`Malformed JSON message: ${body}`);
      channel.nack(msg, false, false);
      return;
    }

    const correlationId = message.correlation_id || uuidv4();
    const text = message.text;

    try {
      if (!text || typeof text !== "string") {
        throw new Error('Message must contain a valid "text" string.');
      }

      logger.info(
        `Processing message ${correlationId} for NLP task: sentiment_analysis`,
      );

      const processedData = await nlpProcessor.process(text);

      const outputMessage = {
        correlation_id: correlationId,
        original_text: text,
        processed_output: processedData,
        nlp_task: "sentiment_analysis",
        timestamp: new Date().toISOString(),
      };

      logger.info(`Publishing processed result to output queue`, {
        correlation_id: correlationId,
        processed_output: processedData,
        nlp_task: "sentiment_analysis"
      });

      channel.sendToQueue(
        "text_output_queue",
        Buffer.from(JSON.stringify(outputMessage)),
        {
          persistent: true,
        },
      );

      logger.info(`Message ${correlationId} processed and published.`);
      channel.ack(msg);
    } catch (error) {
      logger.error(
        `Error processing message ${correlationId}: ${error.message}`,
        { error, body },
      );
      channel.nack(msg, false, false); // Send to DLQ
    }
  }

  async function startConsuming() {
    await init();
    channel.consume(
      "text_input_queue",
      (msg) => {
        if (msg) {
          onMessage(msg);
        }
      },
      { noAck: false },
    );

    logger.info("Waiting for messages. To exit press CTRL+C");

    // Graceful shutdown
    process.on("SIGINT", async () => {
      logger.info("Shutting down gracefully...");
      await channel.close();
      await connection.close();
      process.exit(0);
    });
  }

  return {
    startConsuming,
  };
}

if (require.main === module) {
  const service = createTextProcessorService();
  service.startConsuming().catch((error) => {
    logger.error("Failed to start service", { error: error.message });
    process.exit(1);
  });
}

module.exports = createTextProcessorService;
