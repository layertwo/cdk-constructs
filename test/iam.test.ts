import { Stack } from "aws-cdk-lib";
import { Template, Match } from "aws-cdk-lib/assertions";
import { ForgejoOidcRole, GitHubOidcRole } from "../src";

describe("GitHubOidcRole", () => {
  const stack = new Stack();
  new GitHubOidcRole(stack, "RoleWithOwnerRepo", {
    roleName: "GitHubRoleWithOwnerRepo",
    owner: "owner",
    repo: "repo",
  });
  new GitHubOidcRole(stack, "RoleWithBranch", {
    roleName: "GitHubRoleWithBranch",
    owner: "owner",
    repo: "repo",
    branch: "mainline",
  });
  new GitHubOidcRole(stack, "RoleWithEnvironment", {
    roleName: "GitHubRoleWithEnvironment",
    owner: "owner",
    repo: "repo",
    environment: "production",
  });
  const template = Template.fromStack(stack);
  const baseStatementProps = {
    Action: "sts:AssumeRoleWithWebIdentity",
    Effect: "Allow",
    Principal: {
      Federated: { Ref: Match.stringLikeRegexp("GitHubOidcProvider.*") },
    },
  };

  it("should create a role for scoped repo", () => {
    template.hasResourceProperties("AWS::IAM::Role", {
      RoleName: "GitHubRoleWithOwnerRepo",
      AssumeRolePolicyDocument: {
        Statement: [
          {
            ...baseStatementProps,
            Condition: {
              StringEquals: {
                "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
              },
              StringLike: {
                "token.actions.githubusercontent.com:sub": "repo:owner/repo:*",
              },
            },
          },
        ],
      },
    });
  });

  it("should create a role for branch", () => {
    template.hasResourceProperties("AWS::IAM::Role", {
      RoleName: "GitHubRoleWithBranch",
      AssumeRolePolicyDocument: {
        Statement: [
          {
            ...baseStatementProps,
            Condition: {
              StringEquals: {
                "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
              },
              StringLike: {
                "token.actions.githubusercontent.com:sub":
                  "repo:owner/repo:ref:refs/heads/mainline",
              },
            },
          },
        ],
      },
    });
  });

  it("should create a role for environment", () => {
    template.hasResourceProperties("AWS::IAM::Role", {
      RoleName: "GitHubRoleWithEnvironment",
      AssumeRolePolicyDocument: {
        Statement: [
          {
            ...baseStatementProps,
            Condition: {
              StringEquals: {
                "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
              },
              StringLike: {
                "token.actions.githubusercontent.com:sub":
                  "repo:owner/repo:environment:production",
              },
            },
          },
        ],
      },
    });
  });
});

describe("ForgejoOidcRole", () => {
  const stack = new Stack();
  new ForgejoOidcRole(stack, "ForgejoRoleWithOwnerRepo", {
    host: "code.layertwo.dev",
    owner: "owner",
    repo: "repo",
    roleName: "ForgejoRoleWithOwnerRepo",
  });
  new ForgejoOidcRole(stack, "ForgejoRoleWithBranch", {
    host: "code.layertwo.dev",
    owner: "owner",
    repo: "repo",
    branch: "mainline",
    roleName: "ForgejoRoleWithBranch",
  });
  new ForgejoOidcRole(stack, "ForgejoRoleWithPullRequest", {
    host: "code.layertwo.dev",
    owner: "owner",
    repo: "repo",
    pullRequest: true,
    roleName: "ForgejoRoleWithPullRequest",
  });
  const template = Template.fromStack(stack);
  const baseStatementProps = {
    Action: "sts:AssumeRoleWithWebIdentity",
    Effect: "Allow",
    Principal: {
      Federated: { Ref: Match.stringLikeRegexp("ForgejoOidcProvider.*") },
    },
  };

  it("should create the provider for the Actions issuer", () => {
    template.hasResourceProperties("Custom::AWSCDKOpenIdConnectProvider", {
      Url: "https://code.layertwo.dev/api/actions",
      ClientIDList: ["sts.amazonaws.com"],
    });
  });

  it("should create a role for scoped repo", () => {
    template.hasResourceProperties("AWS::IAM::Role", {
      RoleName: "ForgejoRoleWithOwnerRepo",
      AssumeRolePolicyDocument: {
        Statement: [
          {
            ...baseStatementProps,
            Condition: {
              StringEquals: {
                "code.layertwo.dev/api/actions:aud": "sts.amazonaws.com",
              },
              StringLike: {
                "code.layertwo.dev/api/actions:sub": "repo:owner/repo:*",
              },
            },
          },
        ],
      },
    });
  });

  it("should create a role for branch", () => {
    template.hasResourceProperties("AWS::IAM::Role", {
      RoleName: "ForgejoRoleWithBranch",
      AssumeRolePolicyDocument: {
        Statement: [
          {
            ...baseStatementProps,
            Condition: {
              StringEquals: {
                "code.layertwo.dev/api/actions:aud": "sts.amazonaws.com",
              },
              StringLike: {
                "code.layertwo.dev/api/actions:sub":
                  "repo:owner/repo:ref:refs/heads/mainline",
              },
            },
          },
        ],
      },
    });
  });

  it("should create a role for pull requests", () => {
    template.hasResourceProperties("AWS::IAM::Role", {
      RoleName: "ForgejoRoleWithPullRequest",
      AssumeRolePolicyDocument: {
        Statement: [
          {
            ...baseStatementProps,
            Condition: {
              StringEquals: {
                "code.layertwo.dev/api/actions:aud": "sts.amazonaws.com",
              },
              StringLike: {
                "code.layertwo.dev/api/actions:sub":
                  "repo:owner/repo:pull_request",
              },
            },
          },
        ],
      },
    });
  });
});
