import type { NoteCategory, NoteProps } from "../types.js";

export class Note {
  private constructor(private readonly props: NoteProps) {}

  static reconstitute(props: NoteProps): Note {
    return new Note(props);
  }

  get id(): string {
    return this.props.id;
  }

  get title(): string {
    return this.props.title;
  }

  get content(): string {
    return this.props.content;
  }

  get category(): NoteCategory {
    return this.props.category;
  }

  get tags(): string[] {
    return [...this.props.tags];
  }

  get createdAt(): Date {
    return this.props.createdAt;
  }

  get updatedAt(): Date {
    return this.props.updatedAt;
  }

  toJSON(): NoteProps {
    return {
      ...this.props,
      tags: [...this.props.tags],
    };
  }
}
