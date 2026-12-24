import { ClipboardPipeline, Plugin, type ClipboardInputTransformationData, type ModelElement } from 'ckeditor5';

/** Gives a code block in the editor the attributes it has in Teams. */
export class TeamsCodeBlock extends Plugin {
  init(): void {
    this.editor.conversion.for('editingDowncast').add((dispatcher) =>
      dispatcher.on(
        'insert:codeBlock',
        (_event, data: { item: ModelElement }, { writer, mapper }) => {
          const code = mapper.toViewElement(data.item);
          const block = code?.parent;
          if (!block?.is('element')) return;
          writer.addClass(['language-plaintext', 'skipProofing'], block);
          writer.setAttribute('itemid', `codeBlockEditor-${crypto.randomUUID()}`, block);
        },
        { priority: 'lowest' },
      ),
    );
  }
}

export interface PasteFaults {
  /** The editor takes in what was pasted only after so many ms. */
  delay: number;
  /** The editor takes in everything that is pasted two times. */
  twice: boolean;
}

/** An editor that handles a paste in another way than ours does. */
export function faultyPaste({ delay, twice }: PasteFaults) {
  return class extends Plugin {
    static get requires() {
      return [ClipboardPipeline] as const;
    }

    init(): void {
      const pipeline = this.editor.plugins.get(ClipboardPipeline);
      const ours = new WeakSet<object>();
      pipeline.on(
        'inputTransformation',
        (event, data: ClipboardInputTransformationData) => {
          if (ours.has(data)) return;
          event.stop();
          const insert = () => {
            for (let i = 0; i < (twice ? 2 : 1); i++) {
              const copy = { ...data };
              ours.add(copy);
              pipeline.fire('inputTransformation', copy);
            }
          };
          if (delay > 0) setTimeout(insert, delay);
          else insert();
        },
        { priority: 'highest' },
      );
    }
  };
}
