import {
  App,
  CfnParameter,
  PropertyInjectors,
  RemovalPolicy,
  Stack,
} from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import {
  DomainName,
  EndpointAccessMode,
  EndpointType,
  MockIntegration,
  RestApi,
  SecurityPolicy,
} from "aws-cdk-lib/aws-apigateway";
import { AutoScalingGroup } from "aws-cdk-lib/aws-autoscaling";
import { Certificate } from "aws-cdk-lib/aws-certificatemanager";
import {
  Distribution,
  PriceClass,
  SecurityPolicyProtocol,
} from "aws-cdk-lib/aws-cloudfront";
import { HttpOrigin } from "aws-cdk-lib/aws-cloudfront-origins";
import { AttributeType, BillingMode, Table } from "aws-cdk-lib/aws-dynamodb";
import { InstanceType, MachineImage, Vpc } from "aws-cdk-lib/aws-ec2";
import {
  AsgCapacityProvider,
  Cluster,
  ContainerImage,
  Ec2Service,
  Ec2TaskDefinition,
  FargateService,
  FargateTaskDefinition,
} from "aws-cdk-lib/aws-ecs";
import { ApplicationLoadBalancedFargateService } from "aws-cdk-lib/aws-ecs-patterns";
import { FileSystem } from "aws-cdk-lib/aws-efs";
import {
  ApplicationListener,
  ApplicationListenerProps,
  ApplicationLoadBalancer,
  ApplicationProtocol,
  ListenerAction,
  NetworkListener,
  NetworkListenerAction,
  NetworkListenerProps,
  NetworkLoadBalancer,
  NetworkTargetGroup,
  Protocol,
  SslPolicy,
  TargetType,
} from "aws-cdk-lib/aws-elasticloadbalancingv2";
import { Key, KeySpec, KeyUsage } from "aws-cdk-lib/aws-kms";
import { LogGroup, RetentionDays } from "aws-cdk-lib/aws-logs";
import {
  BlockPublicAccess,
  Bucket,
  BucketAccessControl,
} from "aws-cdk-lib/aws-s3";
import { Topic } from "aws-cdk-lib/aws-sns";
import {
  AutoScalingGroupDefaultsInjector,
  BucketDefaultsInjector,
  DistributionDefaultsInjector,
  Ec2ServiceDefaultsInjector,
  FargateServiceDefaultsInjector,
  FileSystemDefaultsInjector,
  KeyDefaultsInjector,
  LogGroupDefaultsInjector,
  TableDefaultsInjector,
  TopicDefaultsInjector,
  layertwoDefaults,
} from "../src";

const partitionKey = { name: "pk", type: AttributeType.STRING };

function ec2Cluster(stack: Stack): Cluster {
  const vpc = new Vpc(stack, "Vpc");
  const cluster = new Cluster(stack, "Cluster", { vpc });
  const asg = new AutoScalingGroup(stack, "CapacityAsg", {
    vpc,
    instanceType: new InstanceType("t3.micro"),
    machineImage: MachineImage.latestAmazonLinux2023(),
    newInstancesProtectedFromScaleIn: true,
  });
  cluster.addAsgCapacityProvider(
    new AsgCapacityProvider(stack, "Capacity", { autoScalingGroup: asg }),
  );
  return cluster;
}

const blockAll = {
  BlockPublicAcls: true,
  BlockPublicPolicy: true,
  IgnorePublicAcls: true,
  RestrictPublicBuckets: true,
};

describe("BucketDefaultsInjector", () => {
  it("applies the bucket defaults", () => {
    const stack = new Stack();
    PropertyInjectors.of(stack).add(new BucketDefaultsInjector());
    new Bucket(stack, "Bucket");

    const template = Template.fromStack(stack);
    template.hasResourceProperties("AWS::S3::Bucket", {
      PublicAccessBlockConfiguration: blockAll,
      BucketEncryption: {
        ServerSideEncryptionConfiguration: [
          { ServerSideEncryptionByDefault: { SSEAlgorithm: "AES256" } },
        ],
      },
      VersioningConfiguration: { Status: "Enabled" },
    });
    template.hasResourceProperties("AWS::S3::BucketPolicy", {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Effect: "Deny",
            Condition: { Bool: { "aws:SecureTransport": "false" } },
          }),
        ]),
      },
    });
  });

  it("lets explicit props win", () => {
    const stack = new Stack();
    PropertyInjectors.of(stack).add(new BucketDefaultsInjector());
    new Bucket(stack, "Bucket", {
      blockPublicAccess: BlockPublicAccess.BLOCK_ACLS,
      versioned: false,
    });

    const template = Template.fromStack(stack);
    template.hasResourceProperties("AWS::S3::Bucket", {
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        IgnorePublicAcls: true,
        BlockPublicPolicy: Match.absent(),
        RestrictPublicBuckets: Match.absent(),
      },
      VersioningConfiguration: Match.absent(),
    });
  });

  it("fills defaults when props are explicitly undefined", () => {
    const stack = new Stack();
    PropertyInjectors.of(stack).add(new BucketDefaultsInjector());
    new Bucket(stack, "Bucket", {
      blockPublicAccess: undefined,
      encryption: undefined,
      enforceSSL: undefined,
      versioned: undefined,
    });

    Template.fromStack(stack).hasResourceProperties("AWS::S3::Bucket", {
      PublicAccessBlockConfiguration: blockAll,
      BucketEncryption: {
        ServerSideEncryptionConfiguration: [
          { ServerSideEncryptionByDefault: { SSEAlgorithm: "AES256" } },
        ],
      },
      VersioningConfiguration: { Status: "Enabled" },
    });
  });

  it("leaves a bucket with only an encryptionKey alone", () => {
    const stack = new Stack();
    PropertyInjectors.of(stack).add(new BucketDefaultsInjector());
    new Bucket(stack, "Bucket", { encryptionKey: new Key(stack, "Key") });

    Template.fromStack(stack).hasResourceProperties("AWS::S3::Bucket", {
      PublicAccessBlockConfiguration: blockAll,
      BucketEncryption: {
        ServerSideEncryptionConfiguration: [
          { ServerSideEncryptionByDefault: { SSEAlgorithm: "aws:kms" } },
        ],
      },
    });
  });

  it("leaves an explicit public ACL alone", () => {
    const stack = new Stack();
    PropertyInjectors.of(stack).add(new BucketDefaultsInjector());
    new Bucket(stack, "Bucket", {
      accessControl: BucketAccessControl.PUBLIC_READ,
    });

    Template.fromStack(stack).hasResourceProperties("AWS::S3::Bucket", {
      AccessControl: "PublicRead",
    });
  });

  it("keeps the documented public-read recipe working", () => {
    const stack = new Stack();
    PropertyInjectors.of(stack).add(new BucketDefaultsInjector());
    new Bucket(stack, "Bucket", {
      publicReadAccess: true,
      blockPublicAccess: BlockPublicAccess.BLOCK_ACLS,
    });

    const template = Template.fromStack(stack);
    template.hasResourceProperties("AWS::S3::Bucket", {
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        IgnorePublicAcls: true,
        BlockPublicPolicy: Match.absent(),
        RestrictPublicBuckets: Match.absent(),
      },
    });
    template.hasResourceProperties("AWS::S3::BucketPolicy", {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Effect: "Allow",
            Principal: { AWS: "*" },
          }),
        ]),
      },
    });
  });

  it("enforces a TLS 1.2 minimum", () => {
    const stack = new Stack();
    PropertyInjectors.of(stack).add(new BucketDefaultsInjector());
    new Bucket(stack, "Bucket");

    Template.fromStack(stack).hasResourceProperties("AWS::S3::BucketPolicy", {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Effect: "Deny",
            Condition: { NumericLessThan: { "s3:TlsVersion": 1.2 } },
          }),
        ]),
      },
    });
  });

  it("skips the TLS minimum when SSL enforcement is off", () => {
    const stack = new Stack();
    PropertyInjectors.of(stack).add(new BucketDefaultsInjector());
    new Bucket(stack, "Bucket", { enforceSSL: false });

    expect(
      Template.fromStack(stack).findResources("AWS::S3::BucketPolicy"),
    ).toEqual({});
  });
});

describe("TableDefaultsInjector", () => {
  it("applies the table defaults", () => {
    const stack = new Stack();
    PropertyInjectors.of(stack).add(new TableDefaultsInjector());
    new Table(stack, "Table", { partitionKey });

    Template.fromStack(stack).hasResourceProperties("AWS::DynamoDB::Table", {
      BillingMode: "PAY_PER_REQUEST",
      PointInTimeRecoverySpecification: { PointInTimeRecoveryEnabled: true },
      DeletionProtectionEnabled: true,
    });
  });

  it("lets explicit props win", () => {
    const stack = new Stack();
    PropertyInjectors.of(stack).add(new TableDefaultsInjector());
    new Table(stack, "Table", {
      partitionKey,
      billingMode: BillingMode.PROVISIONED,
      deletionProtection: false,
      pointInTimeRecoverySpecification: {
        pointInTimeRecoveryEnabled: false,
      },
    });

    Template.fromStack(stack).hasResourceProperties("AWS::DynamoDB::Table", {
      BillingMode: Match.absent(),
      ProvisionedThroughput: Match.anyValue(),
      DeletionProtectionEnabled: false,
      PointInTimeRecoverySpecification: { PointInTimeRecoveryEnabled: false },
    });
  });

  it("leaves provisioned-capacity tables alone", () => {
    const stack = new Stack();
    PropertyInjectors.of(stack).add(new TableDefaultsInjector());
    new Table(stack, "Table", {
      partitionKey,
      readCapacity: 10,
      writeCapacity: 10,
    });

    Template.fromStack(stack).hasResourceProperties("AWS::DynamoDB::Table", {
      BillingMode: Match.absent(),
      ProvisionedThroughput: {
        ReadCapacityUnits: 10,
        WriteCapacityUnits: 10,
      },
    });
  });

  it("does not protect a table the user destroys", () => {
    const stack = new Stack();
    PropertyInjectors.of(stack).add(new TableDefaultsInjector());
    new Table(stack, "Table", {
      partitionKey,
      removalPolicy: RemovalPolicy.DESTROY,
    });

    Template.fromStack(stack).hasResourceProperties("AWS::DynamoDB::Table", {
      DeletionProtectionEnabled: Match.absent(),
    });
  });

  it("fills defaults when props are explicitly undefined", () => {
    const stack = new Stack();
    PropertyInjectors.of(stack).add(new TableDefaultsInjector());
    new Table(stack, "Table", {
      partitionKey,
      billingMode: undefined,
      deletionProtection: undefined,
      pointInTimeRecoverySpecification: undefined,
    });

    Template.fromStack(stack).hasResourceProperties("AWS::DynamoDB::Table", {
      BillingMode: "PAY_PER_REQUEST",
      PointInTimeRecoverySpecification: { PointInTimeRecoveryEnabled: true },
      DeletionProtectionEnabled: true,
    });
  });

  it("leaves the deprecated pointInTimeRecovery prop alone", () => {
    const stack = new Stack();
    PropertyInjectors.of(stack).add(new TableDefaultsInjector());
    new Table(stack, "Table", { partitionKey, pointInTimeRecovery: false });

    Template.fromStack(stack).hasResourceProperties("AWS::DynamoDB::Table", {
      PointInTimeRecoverySpecification: { PointInTimeRecoveryEnabled: false },
    });
  });
});

describe("LogGroupDefaultsInjector", () => {
  it("applies the retention default", () => {
    const stack = new Stack();
    PropertyInjectors.of(stack).add(new LogGroupDefaultsInjector());
    new LogGroup(stack, "Lg");

    Template.fromStack(stack).hasResourceProperties("AWS::Logs::LogGroup", {
      RetentionInDays: 30,
    });
  });

  it("fills the default when retention is explicitly undefined", () => {
    const stack = new Stack();
    PropertyInjectors.of(stack).add(new LogGroupDefaultsInjector());
    new LogGroup(stack, "Lg", { retention: undefined });

    Template.fromStack(stack).hasResourceProperties("AWS::Logs::LogGroup", {
      RetentionInDays: 30,
    });
  });

  it("lets an explicit retention win", () => {
    const stack = new Stack();
    PropertyInjectors.of(stack).add(new LogGroupDefaultsInjector());
    new LogGroup(stack, "Lg", { retention: RetentionDays.ONE_WEEK });

    Template.fromStack(stack).hasResourceProperties("AWS::Logs::LogGroup", {
      RetentionInDays: 7,
    });
  });

  it("leaves the removal policy alone", () => {
    const stack = new Stack();
    PropertyInjectors.of(stack).add(new LogGroupDefaultsInjector());
    new LogGroup(stack, "Lg");

    Template.fromStack(stack).hasResource("AWS::Logs::LogGroup", {
      DeletionPolicy: "Retain",
    });
  });
});

describe("KeyDefaultsInjector", () => {
  it("enables key rotation", () => {
    const stack = new Stack();
    PropertyInjectors.of(stack).add(new KeyDefaultsInjector());
    new Key(stack, "Key");

    Template.fromStack(stack).hasResourceProperties("AWS::KMS::Key", {
      EnableKeyRotation: true,
    });
  });

  it("lets an explicit rotation setting win", () => {
    const stack = new Stack();
    PropertyInjectors.of(stack).add(new KeyDefaultsInjector());
    new Key(stack, "Key", { enableKeyRotation: false });

    Template.fromStack(stack).hasResourceProperties("AWS::KMS::Key", {
      EnableKeyRotation: false,
    });
  });

  it("leaves asymmetric keys alone", () => {
    const stack = new Stack();
    PropertyInjectors.of(stack).add(new KeyDefaultsInjector());
    new Key(stack, "Key", { keySpec: KeySpec.RSA_2048 });

    Template.fromStack(stack).hasResourceProperties("AWS::KMS::Key", {
      EnableKeyRotation: Match.absent(),
    });
  });

  it("leaves HMAC keys alone", () => {
    const stack = new Stack();
    PropertyInjectors.of(stack).add(new KeyDefaultsInjector());
    new Key(stack, "Key", {
      keySpec: KeySpec.HMAC_256,
      keyUsage: KeyUsage.GENERATE_VERIFY_MAC,
    });

    Template.fromStack(stack).hasResourceProperties("AWS::KMS::Key", {
      EnableKeyRotation: Match.absent(),
    });
  });
});

describe("DistributionDefaultsInjector", () => {
  it("applies the TLS and price class defaults", () => {
    const stack = new Stack();
    PropertyInjectors.of(stack).add(new DistributionDefaultsInjector());
    new Distribution(stack, "Dist", {
      defaultBehavior: { origin: new HttpOrigin("example.com") },
      certificate: new Certificate(stack, "Cert", {
        domainName: "example.com",
      }),
    });

    Template.fromStack(stack).hasResourceProperties(
      "AWS::CloudFront::Distribution",
      {
        DistributionConfig: {
          PriceClass: "PriceClass_100",
          ViewerCertificate: { MinimumProtocolVersion: "TLSv1.2_2021" },
        },
      },
    );
  });

  it("lets explicit TLS and price class settings win", () => {
    const stack = new Stack();
    PropertyInjectors.of(stack).add(new DistributionDefaultsInjector());
    new Distribution(stack, "Dist", {
      defaultBehavior: { origin: new HttpOrigin("example.com") },
      priceClass: PriceClass.PRICE_CLASS_ALL,
      minimumProtocolVersion: SecurityPolicyProtocol.TLS_V1_2_2019,
      certificate: new Certificate(stack, "Cert", {
        domainName: "example.com",
      }),
    });

    Template.fromStack(stack).hasResourceProperties(
      "AWS::CloudFront::Distribution",
      {
        DistributionConfig: {
          PriceClass: "PriceClass_All",
          ViewerCertificate: { MinimumProtocolVersion: "TLSv1.2_2019" },
        },
      },
    );
  });

  it("does not inject a TLS floor without a certificate", () => {
    const stack = new Stack();
    const injected = new DistributionDefaultsInjector().inject(
      {},
      { scope: stack, id: "Dist" },
    );

    expect(injected.minimumProtocolVersion).toBeUndefined();
  });

  it("adds no viewer certificate settings without a certificate", () => {
    const stack = new Stack();
    PropertyInjectors.of(stack).add(new DistributionDefaultsInjector());
    new Distribution(stack, "Dist", {
      defaultBehavior: { origin: new HttpOrigin("example.com") },
    });

    Template.fromStack(stack).hasResourceProperties(
      "AWS::CloudFront::Distribution",
      {
        DistributionConfig: {
          PriceClass: "PriceClass_100",
          ViewerCertificate: Match.absent(),
        },
      },
    );
  });
});

describe("TopicDefaultsInjector", () => {
  it("enforces SSL", () => {
    const stack = new Stack();
    PropertyInjectors.of(stack).add(new TopicDefaultsInjector());
    new Topic(stack, "Topic");

    Template.fromStack(stack).hasResourceProperties("AWS::SNS::TopicPolicy", {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Effect: "Deny",
            Condition: { Bool: { "aws:SecureTransport": "false" } },
          }),
        ]),
      },
    });
  });

  it("lets an explicit enforceSSL: false win", () => {
    const stack = new Stack();
    PropertyInjectors.of(stack).add(new TopicDefaultsInjector());
    new Topic(stack, "Topic", { enforceSSL: false });

    expect(
      Template.fromStack(stack).findResources("AWS::SNS::TopicPolicy"),
    ).toEqual({});
  });
});

describe("AutoScalingGroupDefaultsInjector", () => {
  it("requires IMDSv2", () => {
    const stack = new Stack();
    PropertyInjectors.of(stack).add(new AutoScalingGroupDefaultsInjector());
    new AutoScalingGroup(stack, "Asg", {
      vpc: new Vpc(stack, "Vpc"),
      instanceType: new InstanceType("t3.micro"),
      machineImage: MachineImage.latestAmazonLinux2023(),
    });

    Template.fromStack(stack).hasResourceProperties(
      "AWS::AutoScaling::LaunchConfiguration",
      { MetadataOptions: { HttpTokens: "required" } },
    );
  });
});

describe("FileSystemDefaultsInjector", () => {
  it("encrypts the file system", () => {
    const stack = new Stack();
    PropertyInjectors.of(stack).add(new FileSystemDefaultsInjector());
    new FileSystem(stack, "Fs", { vpc: new Vpc(stack, "Vpc") });

    Template.fromStack(stack).hasResourceProperties("AWS::EFS::FileSystem", {
      Encrypted: true,
    });
  });
});

describe("FargateServiceDefaultsInjector", () => {
  it("rolls back failed deployments", () => {
    const stack = new Stack();
    PropertyInjectors.of(stack).add(new FargateServiceDefaultsInjector());
    const cluster = new Cluster(stack, "Cluster", {
      vpc: new Vpc(stack, "Vpc"),
    });
    const task = new FargateTaskDefinition(stack, "Task");
    task.addContainer("app", { image: ContainerImage.fromRegistry("nginx") });
    new FargateService(stack, "Service", {
      cluster,
      taskDefinition: task,
    });

    Template.fromStack(stack).hasResourceProperties("AWS::ECS::Service", {
      DeploymentConfiguration: {
        DeploymentCircuitBreaker: { Enable: true, Rollback: true },
      },
    });
  });
});

describe("Ec2ServiceDefaultsInjector", () => {
  it("rolls back failed deployments", () => {
    const stack = new Stack();
    PropertyInjectors.of(stack).add(new Ec2ServiceDefaultsInjector());
    const cluster = ec2Cluster(stack);
    const task = new Ec2TaskDefinition(stack, "Task");
    task.addContainer("app", {
      image: ContainerImage.fromRegistry("nginx"),
      memoryLimitMiB: 256,
    });
    new Ec2Service(stack, "Service", {
      cluster,
      taskDefinition: task,
    });

    Template.fromStack(stack).hasResourceProperties("AWS::ECS::Service", {
      DeploymentConfiguration: {
        DeploymentCircuitBreaker: { Enable: true, Rollback: true },
      },
    });
  });
});

describe("ApplicationListenerDefaultsInjector", () => {
  it("covers ECS-pattern listeners even with CDK's PQ feature flag enabled", () => {
    const app = new App({
      context: {
        "@aws-cdk/aws-elasticloadbalancingv2:usePostQuantumTlsPolicy": true,
      },
      propertyInjectors: layertwoDefaults(),
    });
    const stack = new Stack(app, "Stack");
    new ApplicationLoadBalancedFargateService(stack, "Service", {
      vpc: new Vpc(stack, "Vpc"),
      certificate: new Certificate(stack, "Cert", {
        domainName: "example.com",
      }),
      taskImageOptions: { image: ContainerImage.fromRegistry("nginx") },
    });

    Template.fromStack(stack).hasResourceProperties(
      "AWS::ElasticLoadBalancingV2::Listener",
      {
        Protocol: "HTTPS",
        SslPolicy: "ELBSecurityPolicy-TLS13-1-2-Res-PQ-2025-09",
      },
    );
  });

  it.each([
    { protocol: ApplicationProtocol.HTTPS },
    { port: 443 },
    { port: 8443 },
    { protocol: ApplicationProtocol.HTTPS, port: 9443 },
  ])("defaults HTTPS listeners to restricted PQ: %j", (options) => {
    const app = new App({ propertyInjectors: layertwoDefaults() });
    const stack = new Stack(app, "Stack");
    const lb = new ApplicationLoadBalancer(stack, "LB", {
      vpc: new Vpc(stack, "Vpc"),
    });
    lb.addListener("Listener", {
      ...options,
      certificates: [
        new Certificate(stack, "Cert", { domainName: "example.com" }),
      ],
      defaultAction: ListenerAction.fixedResponse(200),
    });

    Template.fromStack(stack).hasResourceProperties(
      "AWS::ElasticLoadBalancingV2::Listener",
      {
        Protocol: "HTTPS",
        SslPolicy: "ELBSecurityPolicy-TLS13-1-2-Res-PQ-2025-09",
      },
    );
  });

  it.each([
    { port: 80 },
    { protocol: ApplicationProtocol.HTTP, port: 443 },
    { port: 8080, certificates: [] },
  ])("leaves HTTP listeners alone: %j", (options) => {
    const stack = new Stack(
      new App({ propertyInjectors: layertwoDefaults() }),
      "Stack",
    );
    new ApplicationLoadBalancer(stack, "LB", {
      vpc: new Vpc(stack, "Vpc"),
    }).addListener("Listener", {
      ...options,
      defaultAction: ListenerAction.fixedResponse(200),
    });

    Template.fromStack(stack).hasResourceProperties(
      "AWS::ElasticLoadBalancingV2::Listener",
      {
        Protocol: "HTTP",
        SslPolicy: Match.absent(),
      },
    );
  });

  it.each([false, true])(
    "preserves an explicit policy (token: %s)",
    (token) => {
      const stack = new Stack(
        new App({ propertyInjectors: layertwoDefaults() }),
        "Stack",
      );
      const policy = token
        ? (new CfnParameter(stack, "Policy").valueAsString as SslPolicy)
        : SslPolicy.TLS13_13;
      new ApplicationLoadBalancer(stack, "LB", {
        vpc: new Vpc(stack, "Vpc"),
      }).addListener("Listener", {
        protocol: ApplicationProtocol.HTTPS,
        sslPolicy: policy,
        certificates: [
          new Certificate(stack, "Cert", { domainName: "example.com" }),
        ],
        defaultAction: ListenerAction.fixedResponse(200),
      });

      Template.fromStack(stack).hasResourceProperties(
        "AWS::ElasticLoadBalancingV2::Listener",
        {
          SslPolicy: token
            ? { Ref: "Policy" }
            : "ELBSecurityPolicy-TLS13-1-3-2021-06",
        },
      );
    },
  );
});

describe("NetworkListenerDefaultsInjector", () => {
  it.each([undefined, Protocol.TLS])(
    "defaults TLS listeners to restricted PQ: %s",
    (protocol) => {
      const stack = new Stack(
        new App({
          context: {
            "@aws-cdk/aws-elasticloadbalancingv2:usePostQuantumTlsPolicy": true,
          },
          propertyInjectors: layertwoDefaults(),
        }),
        "Stack",
      );
      const vpc = new Vpc(stack, "Vpc");
      new NetworkLoadBalancer(stack, "LB", { vpc }).addListener("Listener", {
        port: 443,
        protocol,
        certificates: [
          new Certificate(stack, "Cert", { domainName: "example.com" }),
        ],
        defaultAction: NetworkListenerAction.forward([
          new NetworkTargetGroup(stack, "Target", {
            vpc,
            port: 80,
            targetType: TargetType.IP,
          }),
        ]),
      });

      Template.fromStack(stack).hasResourceProperties(
        "AWS::ElasticLoadBalancingV2::Listener",
        {
          Protocol: "TLS",
          SslPolicy: "ELBSecurityPolicy-TLS13-1-2-Res-PQ-2025-09",
        },
      );
    },
  );

  it.each([undefined, Protocol.TCP, Protocol.UDP, Protocol.TCP_UDP])(
    "leaves non-TLS listeners alone: %s",
    (protocol) => {
      const stack = new Stack(
        new App({ propertyInjectors: layertwoDefaults() }),
        "Stack",
      );
      const vpc = new Vpc(stack, "Vpc");
      new NetworkLoadBalancer(stack, "LB", { vpc }).addListener("Listener", {
        port: 443,
        protocol,
        certificates: [],
        defaultAction: NetworkListenerAction.forward([
          new NetworkTargetGroup(stack, "Target", {
            vpc,
            port: 80,
            protocol: protocol ?? Protocol.TCP,
            targetType: TargetType.IP,
          }),
        ]),
      });

      Template.fromStack(stack).hasResourceProperties(
        "AWS::ElasticLoadBalancingV2::Listener",
        {
          Protocol: protocol ?? "TCP",
          SslPolicy: Match.absent(),
        },
      );
    },
  );

  it.each([false, true])(
    "preserves an explicit policy (token: %s)",
    (token) => {
      const stack = new Stack(
        new App({ propertyInjectors: layertwoDefaults() }),
        "Stack",
      );
      const vpc = new Vpc(stack, "Vpc");
      const policy = token
        ? (new CfnParameter(stack, "Policy").valueAsString as SslPolicy)
        : SslPolicy.TLS13_13;
      new NetworkLoadBalancer(stack, "LB", { vpc }).addListener("Listener", {
        port: 443,
        sslPolicy: policy,
        certificates: [
          new Certificate(stack, "Cert", { domainName: "example.com" }),
        ],
        defaultAction: NetworkListenerAction.forward([
          new NetworkTargetGroup(stack, "Target", {
            vpc,
            port: 80,
            targetType: TargetType.IP,
          }),
        ]),
      });

      Template.fromStack(stack).hasResourceProperties(
        "AWS::ElasticLoadBalancingV2::Listener",
        {
          SslPolicy: token
            ? { Ref: "Policy" }
            : "ELBSecurityPolicy-TLS13-1-3-2021-06",
        },
      );
    },
  );
});

describe("listener injector inputs", () => {
  it.each([
    [
      ApplicationListener.PROPERTY_INJECTION_ID,
      {
        protocol: ApplicationProtocol.HTTPS,
        certificates: [],
        sslPolicy: undefined,
      },
    ],
    [
      NetworkListener.PROPERTY_INJECTION_ID,
      { protocol: Protocol.TLS, sslPolicy: undefined },
    ],
  ])("copies props without changing the caller's object: %s", (id, props) => {
    const injector = layertwoDefaults().find((i) => i.constructUniqueId === id);
    expect(injector).toBeDefined();
    const original = { ...props };
    const injected = injector!.inject(props, {
      scope: new Stack(),
      id: "Listener",
    });
    expect(injected).not.toBe(props);
    expect(injected.sslPolicy).toBe(
      "ELBSecurityPolicy-TLS13-1-2-Res-PQ-2025-09",
    );
    expect(props).toEqual(original);
  });

  it("does not infer HTTPS from a certificate without a port or protocol", () => {
    const stack = new Stack();
    const injector = layertwoDefaults().find(
      (i) => i.constructUniqueId === ApplicationListener.PROPERTY_INJECTION_ID,
    );
    expect(injector).toBeDefined();
    const props: Partial<ApplicationListenerProps> = {
      certificates: [
        new Certificate(stack, "Cert", { domainName: "example.com" }),
      ],
    };
    expect(
      injector!.inject(props, { scope: stack, id: "Listener" }).sslPolicy,
    ).toBeUndefined();
  });

  it("does not infer TLS from port 443 without certificates", () => {
    const injector = layertwoDefaults().find(
      (i) => i.constructUniqueId === NetworkListener.PROPERTY_INJECTION_ID,
    );
    expect(injector).toBeDefined();
    const props: Partial<NetworkListenerProps> = { port: 443 };
    expect(
      injector!.inject(props, { scope: new Stack(), id: "Listener" }).sslPolicy,
    ).toBeUndefined();
  });
});

describe("ApiGatewayDomainNameDefaultsInjector", () => {
  it.each([
    {},
    { endpointType: EndpointType.REGIONAL },
    { securityPolicy: undefined, endpointAccessMode: undefined },
  ])("defaults regional domains to PQ and BASIC: %j", (options) => {
    const stack = new Stack(
      new App({ propertyInjectors: layertwoDefaults() }),
      "Stack",
    );
    new DomainName(stack, "Domain", {
      domainName: "example.com",
      certificate: new Certificate(stack, "Cert", {
        domainName: "example.com",
      }),
      ...options,
    });

    Template.fromStack(stack).hasResourceProperties(
      "AWS::ApiGateway::DomainName",
      {
        SecurityPolicy: "SecurityPolicy_TLS13_1_2_PFS_PQ_2025_09",
        EndpointAccessMode: "BASIC",
        EndpointConfiguration: { Types: ["REGIONAL"] },
      },
    );
  });

  it("preserves an explicit STRICT access mode", () => {
    const stack = new Stack(
      new App({ propertyInjectors: layertwoDefaults() }),
      "Stack",
    );
    new DomainName(stack, "Domain", {
      domainName: "example.com",
      certificate: new Certificate(stack, "Cert", {
        domainName: "example.com",
      }),
      endpointAccessMode: EndpointAccessMode.STRICT,
    });

    Template.fromStack(stack).hasResourceProperties(
      "AWS::ApiGateway::DomainName",
      {
        SecurityPolicy: "SecurityPolicy_TLS13_1_2_PFS_PQ_2025_09",
        EndpointAccessMode: "STRICT",
      },
    );
  });

  it.each([false, true])(
    "preserves an explicit policy without adding access mode (token: %s)",
    (token) => {
      const stack = new Stack(
        new App({ propertyInjectors: layertwoDefaults() }),
        "Stack",
      );
      new DomainName(stack, "Domain", {
        domainName: "example.com",
        certificate: new Certificate(stack, "Cert", {
          domainName: "example.com",
        }),
        securityPolicy: token
          ? (new CfnParameter(stack, "Policy").valueAsString as SecurityPolicy)
          : SecurityPolicy.TLS_1_2,
      });

      Template.fromStack(stack).hasResourceProperties(
        "AWS::ApiGateway::DomainName",
        {
          SecurityPolicy: token ? { Ref: "Policy" } : "TLS_1_2",
          EndpointAccessMode: Match.absent(),
        },
      );
    },
  );

  it.each([undefined, EndpointAccessMode.BASIC, EndpointAccessMode.STRICT])(
    "fills only a missing mode for an explicit enhanced policy: %s",
    (endpointAccessMode) => {
      const stack = new Stack(
        new App({ propertyInjectors: layertwoDefaults() }),
        "Stack",
      );
      new DomainName(stack, "Domain", {
        domainName: "example.com",
        certificate: new Certificate(stack, "Cert", {
          domainName: "example.com",
        }),
        securityPolicy: SecurityPolicy.TLS13_1_3_2025_09,
        endpointAccessMode,
      });

      Template.fromStack(stack).hasResourceProperties(
        "AWS::ApiGateway::DomainName",
        {
          SecurityPolicy: "SecurityPolicy_TLS13_1_3_2025_09",
          EndpointAccessMode: endpointAccessMode ?? "BASIC",
        },
      );
    },
  );

  it("defaults edge domains to the edge PFS policy", () => {
    const stack = new Stack(
      new App({ propertyInjectors: layertwoDefaults() }),
      "Stack",
    );
    new DomainName(stack, "Domain", {
      domainName: "example.com",
      certificate: new Certificate(stack, "Cert", {
        domainName: "example.com",
      }),
      endpointType: EndpointType.EDGE,
    });

    Template.fromStack(stack).hasResourceProperties(
      "AWS::ApiGateway::DomainName",
      {
        SecurityPolicy: "SecurityPolicy_TLS12_PFS_2025_EDGE",
        EndpointAccessMode: "BASIC",
        EndpointConfiguration: { Types: ["EDGE"] },
      },
    );
  });

  it.each([
    [SecurityPolicy.TLS_1_2, "TLS_1_2", undefined],
    [SecurityPolicy.TLS13_2025_EDGE, "SecurityPolicy_TLS13_2025_EDGE", "BASIC"],
  ] as const)(
    "preserves explicit edge policies: %s",
    (securityPolicy, expected, mode) => {
      const stack = new Stack(
        new App({ propertyInjectors: layertwoDefaults() }),
        "Stack",
      );
      new DomainName(stack, "Domain", {
        domainName: "example.com",
        certificate: new Certificate(stack, "Cert", {
          domainName: "example.com",
        }),
        endpointType: EndpointType.EDGE,
        securityPolicy,
      });

      Template.fromStack(stack).hasResourceProperties(
        "AWS::ApiGateway::DomainName",
        {
          SecurityPolicy: expected,
          EndpointAccessMode: mode ?? Match.absent(),
        },
      );
    },
  );

  it("does not hide an incompatible explicit policy", () => {
    const stack = new Stack(
      new App({ propertyInjectors: layertwoDefaults() }),
      "Stack",
    );
    expect(
      () =>
        new DomainName(stack, "Domain", {
          domainName: "example.com",
          certificate: new Certificate(stack, "Cert", {
            domainName: "example.com",
          }),
          endpointType: EndpointType.EDGE,
          securityPolicy: SecurityPolicy.TLS13_1_2_PFS_PQ_2025_09,
        }),
    ).toThrow(/not supported for edge-optimized endpoints/);
  });

  it("leaves unresolved enhanced-looking policy tokens alone", () => {
    const stack = new Stack(
      new App({ propertyInjectors: layertwoDefaults() }),
      "Stack",
    );
    new DomainName(stack, "Domain", {
      domainName: "example.com",
      certificate: new Certificate(stack, "Cert", {
        domainName: "example.com",
      }),
      securityPolicy:
        `SecurityPolicy_${new CfnParameter(stack, "Suffix").valueAsString}` as SecurityPolicy,
    });

    Template.fromStack(stack).hasResourceProperties(
      "AWS::ApiGateway::DomainName",
      {
        SecurityPolicy: {
          "Fn::Join": ["", ["SecurityPolicy_", { Ref: "Suffix" }]],
        },
        EndpointAccessMode: Match.absent(),
      },
    );
  });

  it("does not choose a policy for a private endpoint", () => {
    const injector = layertwoDefaults().find(
      (i) => i.constructUniqueId === DomainName.PROPERTY_INJECTION_ID,
    );
    const props = { endpointType: EndpointType.PRIVATE };
    expect(
      injector!.inject(props, { scope: new Stack(), id: "Domain" }),
    ).toEqual(props);
  });

  it("fills a mode for a known enhanced policy even when endpoint type is unresolved", () => {
    const stack = new Stack();
    const injector = layertwoDefaults().find(
      (i) => i.constructUniqueId === DomainName.PROPERTY_INJECTION_ID,
    );
    const props = Object.freeze({
      endpointType: new CfnParameter(stack, "Type")
        .valueAsString as EndpointType,
      securityPolicy: SecurityPolicy.TLS13_1_3_2025_09,
    });
    expect(injector!.inject(props, { scope: stack, id: "Domain" })).toEqual({
      ...props,
      endpointAccessMode: "BASIC",
    });
    expect(props).not.toHaveProperty("endpointAccessMode");
  });

  it("leaves mTLS domains alone", () => {
    const stack = new Stack(
      new App({ propertyInjectors: layertwoDefaults() }),
      "Stack",
    );
    new DomainName(stack, "Domain", {
      domainName: "example.com",
      certificate: new Certificate(stack, "Cert", {
        domainName: "example.com",
      }),
      mtls: {
        bucket: Bucket.fromBucketName(stack, "TrustStore", "trust-store"),
        key: "trust.pem",
      },
    });

    Template.fromStack(stack).hasResourceProperties(
      "AWS::ApiGateway::DomainName",
      {
        SecurityPolicy: Match.absent(),
        EndpointAccessMode: Match.absent(),
        MutualTlsAuthentication: {
          TruststoreUri: "s3://trust-store/trust.pem",
        },
      },
    );
  });

  it("leaves unresolved endpoint types alone", () => {
    const stack = new Stack();
    const props = {
      endpointType: new CfnParameter(stack, "Type")
        .valueAsString as EndpointType,
    };
    const injector = layertwoDefaults().find(
      (i) => i.constructUniqueId === DomainName.PROPERTY_INJECTION_ID,
    );
    expect(injector).toBeDefined();
    expect(injector!.inject(props, { scope: stack, id: "Domain" })).toEqual(
      props,
    );
  });

  it("copies props without changing the caller's object", () => {
    const injector = layertwoDefaults().find(
      (i) => i.constructUniqueId === DomainName.PROPERTY_INJECTION_ID,
    );
    expect(injector).toBeDefined();
    const props = Object.freeze({
      securityPolicy: undefined,
      endpointAccessMode: undefined,
    });
    const injected = injector!.inject(props, {
      scope: new Stack(),
      id: "Domain",
    });
    expect(injected).not.toBe(props);
    expect(injected.securityPolicy).toBe(
      "SecurityPolicy_TLS13_1_2_PFS_PQ_2025_09",
    );
    expect(injected.endpointAccessMode).toBe("BASIC");
    expect(props).toEqual({
      securityPolicy: undefined,
      endpointAccessMode: undefined,
    });
  });

  it("covers domains created by the RestApi helper", () => {
    const stack = new Stack(
      new App({ propertyInjectors: layertwoDefaults() }),
      "Stack",
    );
    const api = new RestApi(stack, "Api", {
      endpointTypes: [EndpointType.REGIONAL],
      domainName: {
        domainName: "example.com",
        certificate: new Certificate(stack, "Cert", {
          domainName: "example.com",
        }),
      },
    });
    api.root.addMethod("GET", new MockIntegration());

    Template.fromStack(stack).hasResourceProperties(
      "AWS::ApiGateway::DomainName",
      {
        SecurityPolicy: "SecurityPolicy_TLS13_1_2_PFS_PQ_2025_09",
        EndpointAccessMode: "BASIC",
      },
    );
    Template.fromStack(stack).hasResourceProperties(
      "AWS::ApiGateway::RestApi",
      {
        SecurityPolicy: Match.absent(),
      },
    );
  });
});

describe("layertwoDefaults", () => {
  it("registers at the App level for every stack", () => {
    const app = new App({ propertyInjectors: layertwoDefaults() });
    const stack = new Stack(app, "Stack");
    new Bucket(stack, "Bucket");
    new Table(stack, "Table", { partitionKey });
    new LogGroup(stack, "Lg");

    const template = Template.fromStack(stack);
    template.hasResourceProperties("AWS::S3::Bucket", {
      VersioningConfiguration: { Status: "Enabled" },
    });
    template.hasResourceProperties("AWS::DynamoDB::Table", {
      BillingMode: "PAY_PER_REQUEST",
    });
    template.hasResourceProperties("AWS::Logs::LogGroup", {
      RetentionInDays: 30,
    });
  });

  it("returns exactly one injector per construct class", () => {
    expect(layertwoDefaults().map((i) => i.constructUniqueId)).toEqual([
      Bucket.PROPERTY_INJECTION_ID,
      Table.PROPERTY_INJECTION_ID,
      LogGroup.PROPERTY_INJECTION_ID,
      Key.PROPERTY_INJECTION_ID,
      Distribution.PROPERTY_INJECTION_ID,
      Topic.PROPERTY_INJECTION_ID,
      AutoScalingGroup.PROPERTY_INJECTION_ID,
      FargateService.PROPERTY_INJECTION_ID,
      Ec2Service.PROPERTY_INJECTION_ID,
      FileSystem.PROPERTY_INJECTION_ID,
      ApplicationListener.PROPERTY_INJECTION_ID,
      NetworkListener.PROPERTY_INJECTION_ID,
      DomainName.PROPERTY_INJECTION_ID,
    ]);
  });
});
