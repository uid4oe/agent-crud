import type { MessageProps, MessageRole } from "../types.js";

export class Message {
  private constructor(private readonly props: MessageProps) {}

  static reconstitute(props: MessageProps): Message {
    return new Message(props);
  }

  get id(): string {
    return this.props.id;
  }

  get conversationId(): string {
    return this.props.conversationId;
  }

  get role(): MessageRole {
    return this.props.role;
  }

  get content(): string {
    return this.props.content;
  }

  get createdAt(): Date {
    return this.props.createdAt;
  }

  toJSON(): MessageProps {
    return { ...this.props };
  }
}
