const amqp = require("amqplib");
const { v4: uuidv4 } = require("uuid");

describe("Message Flow Integration Test", () => {
  let connection;
  let channel;
  const inputQueue = "text_input_queue";
  const outputQueue = "text_output_queue";
  const dlq = "text_dead_letter_queue";

  beforeAll(async () => {
    // Assume docker-compose is running
    connection = await amqp.connect({
      hostname: process.env.RABBITMQ_HOST || "localhost",
      port: process.env.RABBITMQ_PORT || 5672,
      username: process.env.RABBITMQ_USER || "guest",
      password: process.env.RABBITMQ_PASS || "guest",
    });
    channel = await connection.createChannel();

    // Purge queues for clean test
    await channel.purgeQueue(inputQueue);
    await channel.purgeQueue(outputQueue);
    await channel.purgeQueue(dlq);
  });

  afterAll(async () => {
    await channel.close();
    await connection.close();
  });

  it("should process valid message and publish to output queue", async () => {
    const correlationId = uuidv4();
    const testMessage = {
      correlation_id: correlationId,
      text: "This is a great product!",
    };

    // Send message to input queue
    channel.sendToQueue(inputQueue, Buffer.from(JSON.stringify(testMessage)), {
      persistent: true,
    });

    // Wait for processing (assume service is running)
    await new Promise((resolve) => setTimeout(resolve, 5000)); // Adjust based on processing time

    // Check output queue
    const outputMsg = await channel.get(outputQueue, { noAck: true });
    expect(outputMsg).not.toBeNull();

    const outputBody = JSON.parse(outputMsg.content.toString());
    expect(outputBody.correlation_id).toBe(correlationId);
    expect(outputBody.original_text).toBe(testMessage.text);
    expect(outputBody.nlp_task).toBe("sentiment_analysis");
    expect(outputBody.processed_output).toHaveProperty("sentiment");
    expect(outputBody.timestamp).toBeDefined();
  }, 10000);

  it("should send invalid message to DLQ", async () => {
    const testMessage = {
      correlation_id: uuidv4(),
      text: "", // Invalid
    };

    channel.sendToQueue(inputQueue, Buffer.from(JSON.stringify(testMessage)), {
      persistent: true,
    });

    await new Promise((resolve) => setTimeout(resolve, 5000));

    // Check DLQ
    const dlqMsg = await channel.get(dlq, { noAck: true });
    expect(dlqMsg).not.toBeNull();

    const dlqBody = JSON.parse(dlqMsg.content.toString());
    expect(dlqBody.correlation_id).toBe(testMessage.correlation_id);
  }, 10000);
});
