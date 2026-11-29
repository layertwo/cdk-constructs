import {
  InjectionContext,
  IPropertyInjector,
  RemovalPolicy,
} from "aws-cdk-lib";
import {
  Distribution,
  PriceClass,
  SecurityPolicyProtocol,
} from "aws-cdk-lib/aws-cloudfront";
import { BillingMode, Table } from "aws-cdk-lib/aws-dynamodb";
import { Key, KeySpec } from "aws-cdk-lib/aws-kms";
import { LogGroup, RetentionDays } from "aws-cdk-lib/aws-logs";
import {
  BlockPublicAccess,
  Bucket,
  BucketAccessControl,
  BucketEncryption,
} from "aws-cdk-lib/aws-s3";

/**
 * Secure S3 bucket defaults. Explicit props win.
 */
export class BucketDefaultsInjector implements IPropertyInjector {
  public readonly constructUniqueId: string = Bucket.PROPERTY_INJECTION_ID;

  public inject(originalProps: any, _context: InjectionContext): any {
    const props = { ...originalProps };

    props.enforceSSL ??= true;
    props.versioned ??= true;
    if (props.encryption === undefined && props.encryptionKey === undefined) {
      props.encryption = BucketEncryption.S3_MANAGED;
    }
    const wantsPublicAcl =
      props.accessControl !== undefined &&
      props.accessControl !== BucketAccessControl.PRIVATE;
    if (!wantsPublicAcl) {
      props.blockPublicAccess ??= BlockPublicAccess.BLOCK_ALL;
    }

    return props;
  }
}

/**
 * DynamoDB table defaults: on-demand, PITR, deletion protection. Explicit props win.
 */
export class TableDefaultsInjector implements IPropertyInjector {
  public readonly constructUniqueId: string = Table.PROPERTY_INJECTION_ID;

  public inject(originalProps: any, _context: InjectionContext): any {
    const props = { ...originalProps };

    if (props.readCapacity === undefined && props.writeCapacity === undefined) {
      props.billingMode ??= BillingMode.PAY_PER_REQUEST;
    }
    const willDelete =
      props.removalPolicy === RemovalPolicy.DESTROY ||
      props.removalPolicy === RemovalPolicy.SNAPSHOT;
    if (!willDelete) {
      props.deletionProtection ??= true;
    }
    if (
      props.pointInTimeRecovery === undefined &&
      props.pointInTimeRecoverySpecification === undefined
    ) {
      props.pointInTimeRecoverySpecification = {
        pointInTimeRecoveryEnabled: true,
      };
    }

    return props;
  }
}

/**
 * CloudWatch log group retention. Explicit props win.
 */
export class LogGroupDefaultsInjector implements IPropertyInjector {
  public readonly constructUniqueId: string = LogGroup.PROPERTY_INJECTION_ID;

  public inject(originalProps: any, _context: InjectionContext): any {
    const props = { ...originalProps };

    props.retention ??= RetentionDays.ONE_MONTH;

    return props;
  }
}

/**
 * KMS key rotation. Explicit props win.
 */
export class KeyDefaultsInjector implements IPropertyInjector {
  public readonly constructUniqueId: string = Key.PROPERTY_INJECTION_ID;

  public inject(originalProps: any, _context: InjectionContext): any {
    const props = { ...originalProps };

    if (
      props.keySpec === undefined ||
      props.keySpec === KeySpec.SYMMETRIC_DEFAULT
    ) {
      props.enableKeyRotation ??= true;
    }

    return props;
  }
}

/**
 * CloudFront TLS floor and price class. Explicit props win.
 */
export class DistributionDefaultsInjector implements IPropertyInjector {
  public readonly constructUniqueId: string =
    Distribution.PROPERTY_INJECTION_ID;

  public inject(originalProps: any, _context: InjectionContext): any {
    const props = { ...originalProps };

    if (props.certificate !== undefined) {
      props.minimumProtocolVersion ??= SecurityPolicyProtocol.TLS_V1_2_2021;
    }
    props.priceClass ??= PriceClass.PRICE_CLASS_100;

    return props;
  }
}

/**
 * Returns this library's baseline injectors: bucket, table, log group, key,
 * distribution. One injector per class, so nothing is silently replaced.
 */
export function layertwoDefaults(): IPropertyInjector[] {
  return [
    new BucketDefaultsInjector(),
    new TableDefaultsInjector(),
    new LogGroupDefaultsInjector(),
    new KeyDefaultsInjector(),
    new DistributionDefaultsInjector(),
  ];
}
