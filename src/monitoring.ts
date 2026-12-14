import { Stack } from "aws-cdk-lib";
import { AlarmBase } from "aws-cdk-lib/aws-cloudwatch";
import { SnsAction } from "aws-cdk-lib/aws-cloudwatch-actions";
import { Topic } from "aws-cdk-lib/aws-sns";
import { Construct } from "constructs";

/** Account holding the central alarms topic. */
const MONITORING_ACCOUNT = "833207323866";

/**
 * CloudWatch alarm action that publishes to the Layertwo monitoring account's
 * regional `alarms` topic.
 */
export class LayertwoAlarmAction extends SnsAction {
  constructor(scope: Construct, id: string) {
    const stack = Stack.of(scope);
    const arn = `arn:aws:sns:${stack.region}:${MONITORING_ACCOUNT}:alarms`;
    super(Topic.fromTopicArn(scope, id, arn));
  }
}

/** Structural subset of cdk-monitoring-constructs' `AlarmActionStrategyProps`. */
export interface LayertwoAlarmActionStrategyProps {
  readonly alarm: AlarmBase;
}

/**
 * `IAlarmActionStrategy` for cdk-monitoring-constructs that publishes to the
 * Layertwo monitoring account's regional `alarms` topic.
 */
export class LayertwoAlarmActionStrategy {
  addAlarmActions(props: LayertwoAlarmActionStrategyProps): void {
    props.alarm.addAlarmAction(
      new LayertwoAlarmAction(props.alarm, "LayertwoAlarmAction"),
    );
  }
}
