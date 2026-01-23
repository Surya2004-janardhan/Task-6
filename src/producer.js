require("dotenv").config();
const amqp = require("amqplib");
const { v4: uuidv4 } = require("uuid");

async function sendMessages() {
  try {
    const connection = await amqp.connect({
      hostname: process.env.RABBITMQ_HOST || "localhost",
      port: process.env.RABBITMQ_PORT || 5672,
      username: process.env.RABBITMQ_USER || "guest",
      password: process.env.RABBITMQ_PASS || "guest",
    });
    const channel = await connection.createChannel();

    await channel.assertQueue("text_input_queue", {
      durable: true,
      arguments: {
        "x-dead-letter-exchange": "",
        "x-dead-letter-routing-key": "text_dead_letter_queue",
      },
    });

    const testMessages = [
      {
        correlation_id: uuidv4(),
        text: "I love this product, it's amazing and highly recommended!",
        language: "en",
      },
      {
        correlation_id: uuidv4(),
        text: "This is an utterly disappointing experience, everything went wrong and I regret my purchase.",
        language: "en",
      },
      {
        correlation_id: uuidv4(),
        text: "Neutral statement about a neutral topic, providing no strong positive or negative feelings.",
        language: "en",
      },
      { correlation_id: uuidv4(), text: "" }, // Empty text, should go to DLQ
      {
        correlation_id: uuidv4(),
        not_text_field: "This is invalid JSON format for the 'text' field.",
      }, // Invalid format
    ];

    for (const msg of testMessages) {
      channel.sendToQueue(
        "text_input_queue",
        Buffer.from(JSON.stringify(msg)),
        {
          persistent: true,
        },
      );
      console.log(`Sent message: ${msg.correlation_id || "N/A"}`);
      await new Promise((resolve) => setTimeout(resolve, 500)); // Small delay
    }

    await channel.close();
    await connection.close();
    console.log("All messages sent.");
  } catch (error) {
    console.error("Error sending messages:", error);
  }
}

if (require.main === module) {
  sendMessages();
}

module.exports = sendMessages;
