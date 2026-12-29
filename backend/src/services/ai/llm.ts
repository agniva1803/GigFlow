import Anthropic from '@anthropic-ai/sdk';

/**
 * The only place the Anthropic SDK is touched. The agent depends on this small
 * interface, so tests drive it with a scripted fake and no network or key.
 */
export interface TextBlock { type: 'text'; text: string }
export interface ToolUseBlock { type: 'tool_use'; id: string; name: string; input: unknown }
export interface ToolResultBlock { type: 'tool_result'; tool_use_id: string; content: string; is_error?: boolean }
export type AssistantBlock = TextBlock | ToolUseBlock;
export type LlmMessage =
  | { role: 'user'; content: string | ToolResultBlock[] }
  | { role: 'assistant'; content: string | AssistantBlock[] };

export interface LlmToolSpec {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
}

export interface LlmRequest {
  model: string;
  system: string;
  messages: LlmMessage[];
  tools: LlmToolSpec[];
  maxTokens: number;
  timeoutMs: number;
}

export interface LlmResponse {
  content: AssistantBlock[];
  stopReason: 'end_turn' | 'tool_use' | 'max_tokens' | 'other';
  usage: { inputTokens: number; outputTokens: number };
}

export interface LlmClient {
  createMessage(req: LlmRequest): Promise<LlmResponse>;
}

export class AnthropicLlm implements LlmClient {
  private readonly client: Anthropic;

  constructor(apiKey: string) {
    // maxRetries 1: the agent has its own deadline, so we do not let the SDK retry for minutes.
    this.client = new Anthropic({ apiKey, maxRetries: 1 });
  }

  async createMessage(req: LlmRequest): Promise<LlmResponse> {
    const res = await this.client.messages.create(
      {
        model: req.model,
        max_tokens: req.maxTokens,
        system: req.system,
        tools: req.tools as Anthropic.Tool[],
        messages: req.messages as Anthropic.MessageParam[],
      },
      { timeout: req.timeoutMs }
    );

    const content: AssistantBlock[] = [];
    for (const block of res.content) {
      if (block.type === 'text') content.push({ type: 'text', text: block.text });
      else if (block.type === 'tool_use') content.push({ type: 'tool_use', id: block.id, name: block.name, input: block.input });
    }
    const stopReason =
      res.stop_reason === 'end_turn' || res.stop_reason === 'tool_use' || res.stop_reason === 'max_tokens'
        ? res.stop_reason
        : 'other';
    return { content, stopReason, usage: { inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens } };
  }
}
