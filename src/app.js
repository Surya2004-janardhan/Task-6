require("dotenv").config();
const amqp = require("amqplib");
const { v4: uuidv4 } = require("uuid");
const winston = require("winston");
const NlpProcessor = require("./nlp_processor");

const logger = winston.createLogger({
  level: "info",
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json(),
  ),
  transports: [new winston.transports.Console()],
});

class TextProcessorService {
  constructor() {
    this.connection = null;
    this.channel = null;
    this.nlpProcessor = new NlpProcessor(
      process.env.NLP_TASK || "sentiment_analysis",
    );
  }

  async init() {
    try {
      this.connection = await amqp.connect({
        hostname: process.env.RABBITMQ_HOST || "rabbitmq",
        port: process.env.RABBITMQ_PORT || 5672,
        username: process.env.RABBITMQ_USER || "guest",
        password: process.env.RABBITMQ_PASS || "guest",
      });
      this.channel = await this.connection.createChannel();

      // Declare queues
      await this.channel.assertQueue("text_dead_letter_queue", {
        durable: true,
      });
      await this.channel.assertQueue("text_input_queue", {
        durable: true,
        arguments: {
          "x-dead-letter-exchange": "",
          "x-dead-letter-routing-key": "text_dead_letter_queue",
        },
      });
      await this.channel.assertQueue("text_output_queue", { durable: true });

      logger.info("TextProcessorService initialized and queues declared.");
    } catch (error) {
      logger.error("Failed to initialize TextProcessorService", { error });
      throw error;
    }
  }

  async onMessage(msg) {
    const body = msg.content.toString();
    let message;
    try {
      message = JSON.parse(body);
    } catch (e) {
      logger.error(`Malformed JSON message: ${body}`);
      this.channel.nack(msg, false, false);
      return;
    }

    const correlationId = message.correlation_id || uuidv4();
    const text = message.text;

    try {
      if (!text || typeof text !== "string") {
        throw new Error('Message must contain a valid "text" string.');
      }

      logger.info(
        `Processing message ${correlationId} for NLP task: ${this.nlpProcessor.taskType}`,
      );

      const processedData = await this.nlpProcessor.process(text);

      const outputMessage = {
        correlation_id: correlationId,
        original_text: text,
        processed_output: processedData,
        nlp_task: this.nlpProcessor.taskType,
        timestamp: new Date().toISOString(),
      };

      this.channel.sendToQueue(
        "text_output_queue",
        Buffer.from(JSON.stringify(outputMessage)),
        {
          persistent: true,
        },
      );

      logger.info(`Message ${correlationId} processed and published.`);
      this.channel.ack(msg);
    } catch (error) {
      logger.error(
        `Error processing message ${correlationId}: ${error.message}`,
        { error, body },
      );
      this.channel.nack(msg, false, false); // Send to DLQ
    }
  }

  async startConsuming() {
    await this.init();
    this.channel.consume(
      "text_input_queue",
      (msg) => {
        if (msg) {
          this.onMessage(msg);
        }
      },
      { noAck: false },
    );

    logger.info("Waiting for messages. To exit press CTRL+C");

    // Graceful shutdown
    process.on("SIGINT", async () => {
      logger.info("Shutting down gracefully...");
      await this.channel.close();
      await this.connection.close();
      process.exit(0);
    });
  }
}

if (require.main === module) {
  const service = new TextProcessorService();
  service.startConsuming().catch((error) => {
    logger.error("Failed to start service", { error });
    process.exit(1);
  });
}

module.exports = TextProcessorService;
