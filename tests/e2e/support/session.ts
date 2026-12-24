import { afterEach, expect } from 'vitest';
import { TeamsUser, type LaunchOptions } from './browser';
import { FakeTeams } from './fake-teams';

export interface Session {
  /** A new server for each test. */
  readonly fake: FakeTeams;
  /** Starts a browser that is closed after the test, also when the test fails. */
  launchUser(name: string, options?: LaunchOptions): Promise<TeamsUser>;
}

/** Call once at the top of a test file. */
export function useSession(): Session {
  let fake = new FakeTeams();
  let starting: Promise<TeamsUser>[] = [];

  afterEach(async () => {
    const results = await Promise.allSettled(starting);
    const users = results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []));
    const problems = users.flatMap((user) => user.takeProblems());
    const { blocked } = fake;
    await Promise.all(users.map((user) => user.close()));
    starting = [];
    fake = new FakeTeams();
    expect(problems, 'errors on a page').toEqual([]);
    expect(blocked, 'requests to other servers').toEqual([]);
  });

  return {
    get fake() {
      return fake;
    },
    launchUser(name, options) {
      const user = TeamsUser.launch(fake, name, options);
      // A test that fails while two browsers start must not leave an unhandled rejection behind.
      user.catch(() => undefined);
      starting.push(user);
      return user;
    },
  };
}
