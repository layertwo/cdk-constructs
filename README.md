# @layertwo/cdk-constructs

Reusable [AWS CDK](https://aws.amazon.com/cdk/) constructs with secure defaults baked in, for TypeScript projects.

Published to [npm](https://www.npmjs.com/package/@layertwo/cdk-constructs) as a JSII library. Only the TypeScript/JS package is published.

## Installation

```bash
npm install @layertwo/cdk-constructs
```

## Constructs

| Export                        | Applies to                       | Defaults                                                                                                                      |
| ----------------------------- | -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `BucketDefaultsInjector`      | `s3.Bucket`                      | Blocks all public access, S3-managed encryption, SSL enforced, TLS 1.2 minimum, versioning on. Skips `encryption` when `encryptionKey` is set, and `blockPublicAccess` when a public `accessControl` is set. |
| `TableDefaultsInjector`       | `dynamodb.Table`                 | On-demand billing (`PAY_PER_REQUEST`), point-in-time recovery, deletion protection. Skipped when provisioned capacity is passed. |
| `LogGroupDefaultsInjector`    | `logs.LogGroup`                  | One month retention. Logs are never destroyed with the stack.                                                  |
| `KeyDefaultsInjector`         | `kms.Key`                        | Key rotation enabled for symmetric keys.                                                                                     |
| `DistributionDefaultsInjector` | `cloudfront.Distribution`        | TLS 1.2 (2021) floor when a certificate is set, `PRICE_CLASS_100`.                                              |
| `TopicDefaultsInjector`        | `sns.Topic`                      | SSL enforced.                                                                                                                 |
| `AutoScalingGroupDefaultsInjector` | `autoscaling.AutoScalingGroup` | IMDSv2 required.                                                                                                              |
| `FargateServiceDefaultsInjector` | `ecs.FargateService`           | Deployment circuit breaker with rollback.                                                                                     |
| `Ec2ServiceDefaultsInjector`   | `ecs.Ec2Service`                 | Deployment circuit breaker with rollback.                                                                                     |
| `FileSystemDefaultsInjector`   | `efs.FileSystem`                 | Encryption at rest.                                                                                                           |
| `ApplicationListenerDefaultsInjector` | `elasticloadbalancingv2.ApplicationListener` | Restricted hybrid PQ TLS policy for HTTPS listeners, including HTTPS inferred from port 443 or 8443. |
| `NetworkListenerDefaultsInjector` | `elasticloadbalancingv2.NetworkListener` | Restricted hybrid PQ TLS policy for TLS listeners, including TLS inferred from certificates. |
| `ApiGatewayDomainNameDefaultsInjector` | `apigateway.DomainName` | Regional PFS/hybrid PQ policy, edge-specific PFS policy; fills `BASIC` for known enhanced policies, including explicit ones. Skips mTLS. |
| `GitHubOidcRole`          | `iam.Role`                       | Role assumable by GitHub Actions via OIDC, scoped to a repo and optionally a branch or environment.                           |
| `DnsValidatedCertificate` | `certificatemanager.Certificate` | Always DNS-validated against the supplied Route53 hosted zone.                                                                |
| `PythonFunction`          | `lambda.Function`                | Bundles a `uv` project in Docker, hashes the source tree (no re-upload when nothing changed), ARM64 + Python 3.15 by default. |
| `UvLayer`                 | `lambda.LayerVersion`            | Packages a `uv` project's dependencies under `/opt/python`, ARM64 + Python 3.15 by default.                                   |

`layertwoDefaults()` returns all thirteen injectors. They only fill props you leave unset, so passing your own value wins. `API.md` lists classes only; `layertwoDefaults()` is the TypeScript entry point. The other constructs enforce their listed behaviour even when you pass the same prop; all unlisted props pass straight through.

Upgrading from `SecureBucket` / `SecureTable`? They are removed. Use the plain `s3.Bucket` / `dynamodb.Table` L2s with `layertwoDefaults()`. The old classes forced their security props; the injectors only fill unset props, so explicit values now win. For a public website bucket, pass `publicReadAccess: true` together with `blockPublicAccess: BlockPublicAccess.BLOCK_ACLS`.

Two cases need care before you adopt this in an existing stack. Log groups without a retention keep two years by default; adopting this shortens them to 30 days and CloudWatch deletes older events, so set `retention` on groups you need to keep longer. Tables with provisioned secondary indexes (`addGlobalSecondaryIndex` with `readCapacity`/`writeCapacity`) need `billingMode: BillingMode.PROVISIONED`, because the default is on-demand. Existing unencrypted EFS file systems cannot be encrypted in place; they have to be replaced.

## Usage

```typescript
import * as path from "node:path";
import { App } from "aws-cdk-lib";
import {
  DnsValidatedCertificate,
  GitHubOidcRole,
  PythonFunction,
  UvLayer,
  layertwoDefaults,
} from "@layertwo/cdk-constructs";
import { AttributeType, Table } from "aws-cdk-lib/aws-dynamodb";
import { HostedZone } from "aws-cdk-lib/aws-route53";
import { BlockPublicAccess, Bucket } from "aws-cdk-lib/aws-s3";

// Register the baseline once for every stack in the app
const app = new App({ propertyInjectors: layertwoDefaults() });
// then create your stacks with `new MyStack(app, "MyStack")`

// Inside a stack: plain L2s pick up the defaults
const bucket = new Bucket(this, "Assets");

const table = new Table(this, "Sessions", {
  partitionKey: { name: "id", type: AttributeType.STRING },
});

// IAM role for a GitHub Actions workflow on main
const deployRole = new GitHubOidcRole(this, "DeployRole", {
  owner: "layertwo",
  repo: "my-app",
  branch: "main",
});

// ACM certificate validated via Route53
new DnsValidatedCertificate(this, "Cert", {
  domainName: "example.com",
  hostedZone: HostedZone.fromLookup(this, "Zone", {
    domainName: "example.com",
  }),
});

// Python Lambda from a uv project (built in Docker at synth time)
new PythonFunction(this, "Fetcher", {
  rootDir: path.join(__dirname, "../services/fetcher"),
  index: "src/entrypoint/__init__.py",
  handler: "handle_event",
  environment: { TABLE_NAME: table.tableName },
});
```

### Post-quantum TLS defaults and coverage

The listener injectors use `SslPolicy.TLS13_12_RES_PQ` (`ELBSecurityPolicy-TLS13-1-2-Res-PQ-2025-09`), the restricted hybrid post-quantum policy recommended by AWS for [ALB](https://docs.aws.amazon.com/elasticloadbalancing/latest/application/describe-ssl-policies.html) and [NLB](https://docs.aws.amazon.com/elasticloadbalancing/latest/network/describe-ssl-policies.html). It permits TLS 1.2 and TLS 1.3, with hybrid ML-KEM key exchange for capable TLS 1.3 clients. HTTP, TCP and UDP listeners are unchanged. Listeners created by `addListener` or ECS patterns also receive the defaults unless the caller explicitly supplies a policy.

The REST custom-domain injector uses `SecurityPolicy.TLS13_1_2_PFS_PQ_2025_09` (`SecurityPolicy_TLS13_1_2_PFS_PQ_2025_09`) for regional domains, and the separate edge-compatible `SecurityPolicy.TLS12_PFS_2025_EDGE` (`SecurityPolicy_TLS12_PFS_2025_EDGE`) for edge-optimized domains. The edge default hardens cipher suites with forward secrecy; it is not the regional PQ policy. [API Gateway requires an endpoint access mode](https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-security-policies.html) for enhanced policies. The injector fills a missing mode with `BASIC` for any known `SecurityPolicy_` policy, whether defaulted or explicitly supplied, avoiding the additional routing/SNI admission restrictions of `STRICT`. Explicit policies and modes still win, and CDK still rejects incompatible policy/endpoint combinations. Set `endpointAccessMode: EndpointAccessMode.STRICT` explicitly when your architecture supports it. Unresolved policy tokens get no inferred mode; provide the appropriate mode yourself. Private or unresolved endpoint types get no default policy. mTLS domains are left unchanged because enhanced policies cannot currently be combined with mTLS.

**These defaults enable PQ negotiation; they do not require it.** Classical TLS 1.3 and TLS 1.2 clients can still connect using the permitted classical algorithms. A TLS version or cipher-suite name alone does not prove hybrid key exchange was negotiated. Review `cdk diff`, test legacy clients and monitor negotiated key exchange before deploying to an existing stack: the restricted policies remove older cipher suites. Imported resources, L1 (`Cfn*`) resources and listeners created before injector registration are not changed.

The following inventory covers CDK **2.278.0** infrastructure properties that select transport protocols, cipher policies or key-exchange algorithms (reviewed December 2026). Arbitrary application configuration, user data and database parameter maps can expose further engine-specific settings; these are not safely configurable by a universal injector.

| Surface / CDK setting | PQ coverage and action |
| --- | --- |
| ALB / NLB `sslPolicy`, including ECS-pattern listeners | Injected as above; explicit policies win. Backend TLS policy is selected by AWS from the listener policy, not independently by CDK. |
| CloudFront `Distribution.minimumProtocolVersion`; legacy `CloudFrontWebDistribution` viewer-certificate security policy | [Hybrid PQ is already available on viewer TLS 1.3 connections across existing policies](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/secure-connections-supported-viewer-protocols-ciphers.html). Keep the existing `TLSv1.2_2021` floor; raising it is not required to enable PQC. |
| CloudFront HTTP/VPC origins: `originSslProtocols`, legacy `allowedOriginSSLVersions` | These select protocol versions, not PQ groups. No PQ setting is injected for origin connections. Viewer protection is not end-to-end origin protection. |
| API Gateway REST `DomainName.securityPolicy` | Regional PQ and edge PFS defaults for domains without mTLS, including domains created by `RestApi` helpers. Known enhanced policies receive a missing `BASIC` access mode. Private-domain variants outside this L2 are not covered. |
| API Gateway REST default endpoints and private domains: `CfnRestApi.securityPolicy`, `CfnDomainNameV2.securityPolicy` | [PQ policies exist](https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-security-policies-list.html), but these settings are L1-only in this CDK version. Setting a custom-domain policy does **not** protect the separate execute-api endpoint. Configure those explicitly, or disable the default endpoint if appropriate. |
| API Gateway v2 HTTP/WebSocket domain `securityPolicy`; SAM API wrappers | HTTP/WebSocket APIs only expose the TLS 1.2 policy. SAM resources are L1-only and follow the corresponding API Gateway service limitations. No injector added. |
| Transfer Family `CfnServer.securityPolicyName` / `CfnConnector.securityPolicyName` | L1-only. [Server policy `TransferSecurityPolicy-2025-03`](https://docs.aws.amazon.com/transfer/latest/userguide/post-quantum-security-policies.html) supports hybrid ML-KEM for **SFTP/SSH**, not FTPS. Connector policies are a separate policy family; no automatic changes. |
| Cognito `CfnUserPoolDomain.customDomainConfig.securityPolicy` | L1-only in this CDK version. [Custom-domain TLS policies](https://docs.aws.amazon.com/cognito-user-identity-pools/latest/APIReference/API_CustomDomainConfigType.html) use CloudFront; no change to the `UserPoolDomain` L2. |
| OpenSearch `Domain.tlsSecurityPolicy`; legacy Elasticsearch equivalent | [OpenSearch now offers `Policy-Min-TLS-1-2-FIPS-PQ-2026-10`](https://docs.aws.amazon.com/opensearch-service/latest/APIReference/API_DomainEndpointOptions.html), but CDK 2.278.0's enum does not include it. FIPS selection stays explicit; no string workaround or injector added. Do not treat the older PFS policy as PQC. |
| IoT `CfnDomainConfiguration.tlsConfig.securityPolicy` | L1-only. [Published policies](https://docs.aws.amazon.com/iot/latest/developerguide/transport-security.html) select TLS versions/ciphers, not a documented selectable PQ policy. Unchanged. |
| Lightsail `CfnLoadBalancer.tlsPolicyName` | L1-only. [Published load-balancer policies](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-configure-load-balancer-tls-security-policy.html) support up to TLS 1.2, not hybrid PQ TLS. Unchanged. |
| Classic ELB `CfnLoadBalancer.policies` / listener policy names | Legacy SSL negotiation policies; AWS lists [no PQC plan for Classic ELB](https://aws.amazon.com/security/post-quantum-cryptography/aws-pq-readiness-confidentiality/). Migrate rather than inject a nonexistent PQ policy. |
| EC2 VPN tunnel phase 1/2 encryption, integrity and DH-group properties | IPsec/IKE settings, not TLS cipher policies. No generic PQ value is injected. |
| Database parameter groups, including RDS/Aurora `parameters` | Engine/version-specific. For example, [PostgreSQL 18 supports ML-KEM via `ssl_groups`](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/PostgreSQL.Concepts.General.SSL.html). These need engine-specific configuration and client testing, not blanket parameter injection or automatic engine upgrades. |

TLS enablement/minimum-version controls in S3, SNS, SES, RDS Proxy, App Mesh and other services do not select PQ key exchange. Likewise, choosing an at-rest key type is not a transport-security setting. [AWS service API PQ support often depends on the calling SDK/runtime](https://docs.aws.amazon.com/sdkref/latest/guide/pqtls-details.html), not a CDK resource property. This library does not configure clients, enforce PQ-only connections, or add L1 override/aspect machinery.

### Python bundling and caching

`PythonFunction` builds inside AWS's SAM build image for the Python version, so it needs Docker at synth time. The image ships `uv` and a C toolchain, and its glibc matches Lambda. The asset is fingerprinted from the project source — `uv.lock` changes rebuild it, caches and `.venv` do not.

Two things make that fast in CI:

```yaml
# Skip bundling entirely when the source hash matches a previous run.
- uses: actions/cache@v4
  with:
    path: cdk.out
    key: cdk-assets-${{ github.sha }}
    restore-keys: cdk-assets-

# Cache the image layers; type=gha needs BuildKit, and fails on a plain local daemon.
- uses: docker/setup-buildx-action@v3
```

```typescript
const cacheScope = "lambda-bundling";
new PythonFunction(this, "Fetcher", {
  rootDir,
  bundling: process.env.CI
    ? {
        cacheFrom: [{ type: "gha", params: { scope: cacheScope } }],
        cacheTo: { type: "gha", params: { mode: "max", scope: cacheScope } },
      }
    : {},
});
```

The default image is AWS's SAM build image for the selected Python version, so dependencies that need a C toolchain build normally. Pass `bundling.image` to use your own build image.

### Python layers

`UvLayer` packages a project's third-party dependencies into a layer at `/opt/python`. It uses the same bundling engine and defaults as `PythonFunction`; pass it through the function's `layers` prop. A layer is built for one runtime and architecture, so keep them aligned with the functions that use it.

`PythonFunction` still installs its own project's dependencies into the function package, so the layer only saves space when the function's project holds app code and no runtime dependencies. Put the dependencies in the layer's project, or share one layer across functions.

```typescript
const deps = new UvLayer(this, "Deps", {
  rootDir: path.join(__dirname, "../layers/deps"),
});

new PythonFunction(this, "Fetcher", {
  rootDir: path.join(__dirname, "../services/fetcher"),
  layers: [deps],
});
```

## Development

This project uses [Projen](https://projen.io/) for configuration and build management. Configuration lives in `.projenrc.ts`.

### Setup

```bash
yarn install
npx projen          # regenerate project files from .projenrc.ts
```

Node.js 22 or 24 (the versions jsii supports). Dependency upgrades arrive as Renovate PRs — there is no local upgrade task.

### Common commands

```bash
npm run build       # full build: compile (jsii) + test + package
npm run compile     # compile TypeScript only
npm test            # tests with coverage
npm run test:watch  # tests in watch mode
npm run eslint      # linter
npm run package     # generate distributable packages
npx projen          # re-synthesize generated files
```

### Making changes

1. Add the construct in `src/` and export it from `src/index.ts`.
2. Add a matching `test/<name>.test.ts` using CDK assertions.
3. Run `npm run build`.
4. For build/config changes, edit `.projenrc.ts` and run `npx projen`.

Do not edit files marked `~~ Generated by projen` — change `.projenrc.ts` and regenerate instead.

## Technology Stack

- **Language**: TypeScript 5.9
- **Framework**: AWS CDK 2.275.0
- **Testing**: Jest 30 with ts-jest and CDK assertions
- **Linting**: ESLint 9 + Prettier
- **Publishing**: JSII

## Contributing

Ensure `npm run build` passes before opening a PR. Commits on `mainline` follow conventional commits; the release workflow bumps the version and publishes.

## License

Apache-2.0

## Author

Lucas Messenger (1335960+layertwo@users.noreply.github.com)

## Repository

https://github.com/layertwo/cdk-constructs
