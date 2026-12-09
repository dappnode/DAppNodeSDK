import { expect } from "chai";
import { Github } from "../../../src/providers/github/Github.js";

/**
 * These tests exercise the `commentToPr` create-path of `Github` without a
 * broad refactor. We construct a real `Github` instance (which needs
 * `GITHUB_TOKEN`) and then replace its private `octokit` with a minimal stub
 * that records the calls and resolves immediately. The goal is to assert that
 * the create path is awaited, not to verify the entire Octokit surface.
 */
describe("Github.commentToPr - create path is awaited", () => {
  const originalToken = process.env.GITHUB_TOKEN;
  let github: Github;
  let createCommentCalls: number;
  let createCommentResolved: boolean;
  let listCommentsCalls: number;

  beforeEach(() => {
    process.env.GITHUB_TOKEN = "test-token";
    createCommentCalls = 0;
    createCommentResolved = false;
    listCommentsCalls = 0;

    github = new Github({ owner: "acme", repo: "widget" });

    const stub = {
      rest: {
        issues: {
          listComments: async () => {
            listCommentsCalls += 1;
            return { data: [] };
          },
          createComment: async (args: unknown) => {
            createCommentCalls += 1;
            // Simulate a slow request. If `commentToPr` did NOT await the
            // call, it would return before this flag is set.
            await new Promise(resolve => setTimeout(resolve, 25));
            createCommentResolved = true;
            return { data: { id: 1, body: (args as { body: string }).body } };
          },
          updateComment: async () => ({ data: { id: 1 } })
        }
      }
    };

    // Inject the stub into the private field.
    (github as unknown as { octokit: unknown }).octokit = stub;
  });

  afterEach(() => {
    if (originalToken === undefined) delete process.env.GITHUB_TOKEN;
    else process.env.GITHUB_TOKEN = originalToken;
  });

  it("awaits createCommentInPr on the create path", async () => {
    const body = "hello <!-- dappnode-build-comment:v1 -->";
    await github.commentToPr({
      number: 7,
      body,
      isTargetComment: () => false
    });

    expect(listCommentsCalls).to.equal(1);
    expect(createCommentCalls).to.equal(1);
    // Checked with a flag, not elapsed time: a timer can fire a millisecond
    // before `Date.now()` shows the full delay.
    expect(createCommentResolved).to.equal(true);
  });
});
