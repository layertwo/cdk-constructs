import { App, PropertyInjectors, RemovalPolicy, Stack } from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { Certificate } from "aws-cdk-lib/aws-certificatemanager";
import {
  Distribution,
  PriceClass,
  SecurityPolicyProtocol,
} from "aws-cdk-lib/aws-cloudfront";
import { HttpOrigin } from "aws-cdk-lib/aws-cloudfront-origins";
import { AttributeType, BillingMode, Table } from "aws-cdk-lib/aws-dynamodb";
import { Key, KeySpec, KeyUsage } from "aws-cdk-lib/aws-kms";
import { LogGroup, RetentionDays } from "aws-cdk-lib/aws-logs";
import {
  BlockPublicAccess,
  Bucket,
  BucketAccessControl,
} from "aws-cdk-lib/aws-s3";
import {
  BucketDefaultsInjector,
  DistributionDefaultsInjector,
  KeyDefaultsInjector,
  LogGroupDefaultsInjector,
  TableDefaultsInjector,
  layertwoDefaults,
} from "../src";

const partitionKey = { name: "pk", type: AttributeType.STRING };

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
    ]);
  });
});
