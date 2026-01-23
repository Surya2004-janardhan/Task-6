const createNlpProcessor = require("../../src/nlp_processor");

// Mock the Groq client
const mockCreate = jest.fn();
jest.mock("groq-sdk", () => {
  return class Groq {
    constructor(options) {
      // ignore options
    }
    chat = {
      completions: {
        create: mockCreate,
      },
    };
  };
});

const Groq = require("groq-sdk");

process.env.GROQ_API_KEY = "test-api-key";

describe("NlpProcessor", () => {
  let processor;

  beforeEach(() => {
    mockCreate.mockClear();
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe("sentiment_analysis", () => {
    beforeEach(() => {
      processor = createNlpProcessor("sentiment_analysis", "test-api-key");
    });

    it("should process positive sentiment", async () => {
      mockCreate.mockResolvedValue({
        choices: [{ message: { content: "positive" } }],
      });

      const result = await processor.process("I love this!");
      expect(result).toEqual({ sentiment: "positive", score: 0.8 });
    });

    it("should process negative sentiment", async () => {
      mockCreate.mockResolvedValue({
        choices: [{ message: { content: "negative" } }],
      });

      const result = await processor.process("I hate this!");
      expect(result).toEqual({ sentiment: "negative", score: 0.8 });
    });

    it("should throw error for invalid text", async () => {
      await expect(processor.process("")).rejects.toThrow("Invalid text input");
      await expect(processor.process(123)).rejects.toThrow(
        "Invalid text input",
      );
    });
  });

  describe("summarization", () => {
    beforeEach(() => {
      processor = createNlpProcessor("summarization", "test-api-key");
    });

    it("should summarize text", async () => {
      mockCreate.mockResolvedValue({
        choices: [{ message: { content: "This is a summary." } }],
      });

      const result = await processor.process("Long text here...");
      expect(result).toEqual({ summary: "This is a summary." });
    });
  });

  describe("entity_extraction", () => {
    beforeEach(() => {
      processor = createNlpProcessor("entity_extraction", "test-api-key");
    });

    it("should extract entities", async () => {
      mockCreate.mockResolvedValue({
        choices: [
          { message: { content: '[{"name": "John", "type": "PERSON"}]' } },
        ],
      });

      const result = await processor.process("John went to Paris.");
      expect(result).toEqual({ entities: [{ name: "John", type: "PERSON" }] });
    });

    it("should throw error for invalid JSON", async () => {
      mockCreate.mockResolvedValue({
        choices: [{ message: { content: "Invalid JSON" } }],
      });

      await expect(processor.process("Some text")).rejects.toThrow(
        "Invalid JSON response",
      );
    });
  });

  it("should throw error for unsupported task", () => {
    expect(() => createNlpProcessor("unsupported", "test-api-key")).toThrow(
      "Unsupported NLP task type: unsupported",
    );
  });
});
