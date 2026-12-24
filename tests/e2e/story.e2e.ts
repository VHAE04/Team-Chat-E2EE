import { describe, it } from 'vitest';
import { useSession } from './support/session';
import { tellStory } from './support/story';

const session = useSession();

describe('Alice and Bob', () => {
  it('make keys, exchange them in the chat, and talk without the server seeing a word', async () => {
    await tellStory(session, session.fake.direct('Alice', 'Bob'));
  });
});
