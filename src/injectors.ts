import {
  InjectionContext,
  IPropertyInjector,
  RemovalPolicy,
  Token,
} from "aws-cdk-lib";
import {
  DomainName,
  EndpointAccessMode,
  EndpointType,
  SecurityPolicy,
} from "aws-cdk-lib/aws-apigateway";
import { AutoScalingGroup } from "aws-cdk-lib/aws-autoscaling";
import {
  Distribution,
  PriceClass,
  SecurityPolicyProtocol,
} from "aws-cdk-lib/aws-cloudfront";
import { BillingMode, Table } from "aws-cdk-lib/aws-dynamodb";
import { Ec2Service, FargateService } from "aws-cdk-lib/aws-ecs";
import { FileSystem } from "aws-cdk-lib/aws-efs";
import {
  ApplicationListener,
  ApplicationProtocol,
  NetworkListener,
  Protocol,
  SslPolicy,
} from "aws-cdk-lib/aws-elasticloadbalancingv2";
import { Key, KeySpec } from "aws-cdk-lib/aws-kms";
import { LogGroup, RetentionDays } from "aws-cdk-lib/aws-logs";
import {
  BlockPublicAccess,
  Bucket,
  BucketAccessControl,
  BucketEncryption,
} from "aws-cdk-lib/aws-s3";
import { Topic } from "aws-cdk-lib/aws-sns";

/**
 * Secure S3 bucket defaults. Explicit props win.
 */
export class BucketDefaultsInjector implements IPropertyInjector {
  public readonly constructUniqueId: string = Bucket.PROPERTY_INJECTION_ID;

  public inject(originalProps: any, _context: InjectionContext): any {
    const props = { ...originalProps };

    props.enforceSSL ??= true;
    if (props.enforceSSL) {
      props.minimumTLSVersion ??= 1.2;
    }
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
 * SNS topic SSL enforcement. Explicit props win.
 */
export class TopicDefaultsInjector implements IPropertyInjector {
  public readonly constructUniqueId: string = Topic.PROPERTY_INJECTION_ID;

  public inject(originalProps: any, _context: InjectionContext): any {
    const props = { ...originalProps };

    props.enforceSSL ??= true;

    return props;
  }
}

/**
 * Auto Scaling group instance metadata: IMDSv2 required. Explicit props win.
 */
export class AutoScalingGroupDefaultsInjector implements IPropertyInjector {
  public readonly constructUniqueId: string =
    AutoScalingGroup.PROPERTY_INJECTION_ID;

  public inject(originalProps: any, _context: InjectionContext): any {
    const props = { ...originalProps };

    props.requireImdsv2 ??= true;

    return props;
  }
}

/**
 * EFS file system encryption. Explicit props win.
 */
export class FileSystemDefaultsInjector implements IPropertyInjector {
  public readonly constructUniqueId: string = FileSystem.PROPERTY_INJECTION_ID;

  public inject(originalProps: any, _context: InjectionContext): any {
    const props = { ...originalProps };

    props.encrypted ??= true;

    return props;
  }
}

/**
 * ECS Fargate service deployment rollback. Explicit props win.
 */
export class FargateServiceDefaultsInjector implements IPropertyInjector {
  public readonly constructUniqueId: string =
    FargateService.PROPERTY_INJECTION_ID;

  public inject(originalProps: any, _context: InjectionContext): any {
    const props = { ...originalProps };

    props.circuitBreaker ??= { rollback: true };

    return props;
  }
}

/**
 * ECS EC2 service deployment rollback. Explicit props win.
 */
export class Ec2ServiceDefaultsInjector implements IPropertyInjector {
  public readonly constructUniqueId: string = Ec2Service.PROPERTY_INJECTION_ID;

  public inject(originalProps: any, _context: InjectionContext): any {
    const props = { ...originalProps };

    props.circuitBreaker ??= { rollback: true };

    return props;
  }
}

/**
 * ALB HTTPS listener hybrid post-quantum TLS defaults. Explicit props win.
 */
export class ApplicationListenerDefaultsInjector implements IPropertyInjector {
  public readonly constructUniqueId: string =
    ApplicationListener.PROPERTY_INJECTION_ID;

  public inject(originalProps: any, _context: InjectionContext): any {
    const props = { ...originalProps };

    if (
      props.protocol === ApplicationProtocol.HTTPS ||
      (props.protocol === undefined &&
        (props.port === 443 || props.port === 8443))
    ) {
      props.sslPolicy ??= SslPolicy.TLS13_12_RES_PQ;
    }

    return props;
  }
}

/**
 * NLB TLS listener hybrid post-quantum TLS defaults. Explicit props win.
 */
export class NetworkListenerDefaultsInjector implements IPropertyInjector {
  public readonly constructUniqueId: string =
    NetworkListener.PROPERTY_INJECTION_ID;

  public inject(originalProps: any, _context: InjectionContext): any {
    const props = { ...originalProps };
    const protocol =
      props.protocol ??
      (props.certificates?.length ? Protocol.TLS : Protocol.TCP);

    if (protocol === Protocol.TLS) {
      props.sslPolicy ??= SslPolicy.TLS13_12_RES_PQ;
    }

    return props;
  }
}

/**
 * REST API domain TLS defaults: regional hybrid PQ and edge PFS. Explicit props win.
 * Known enhanced policies default to BASIC access mode. mTLS domains are unchanged.
 */
export class ApiGatewayDomainNameDefaultsInjector implements IPropertyInjector {
  public readonly constructUniqueId: string = DomainName.PROPERTY_INJECTION_ID;

  public inject(originalProps: any, _context: InjectionContext): any {
    const props = { ...originalProps };

    if (props.mtls !== undefined) {
      return props;
    }

    if (props.securityPolicy === undefined) {
      const endpointType = props.endpointType ?? EndpointType.REGIONAL;
      if (endpointType === EndpointType.REGIONAL) {
        props.securityPolicy = SecurityPolicy.TLS13_1_2_PFS_PQ_2025_09;
      } else if (endpointType === EndpointType.EDGE) {
        props.securityPolicy = SecurityPolicy.TLS12_PFS_2025_EDGE;
      }
    }

    if (
      !Token.isUnresolved(props.securityPolicy) &&
      props.securityPolicy?.startsWith("SecurityPolicy_")
    ) {
      // BASIC enables the policy without changing routing/SNI admission rules.
      props.endpointAccessMode ??= EndpointAccessMode.BASIC;
    }

    return props;
  }
}

/**
 * Returns this library's baseline injectors: bucket, table, log group, key,
 * distribution, topic, auto scaling group, Fargate service, EC2 service,
 * file system, application listener, network listener and REST API domain.
 * One injector per class, so nothing is silently replaced.
 */
export function layertwoDefaults(): IPropertyInjector[] {
  return [
    new BucketDefaultsInjector(),
    new TableDefaultsInjector(),
    new LogGroupDefaultsInjector(),
    new KeyDefaultsInjector(),
    new DistributionDefaultsInjector(),
    new TopicDefaultsInjector(),
    new AutoScalingGroupDefaultsInjector(),
    new FargateServiceDefaultsInjector(),
    new Ec2ServiceDefaultsInjector(),
    new FileSystemDefaultsInjector(),
    new ApplicationListenerDefaultsInjector(),
    new NetworkListenerDefaultsInjector(),
    new ApiGatewayDomainNameDefaultsInjector(),
  ];
}
