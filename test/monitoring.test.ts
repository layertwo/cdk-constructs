import { App, Stack } from "aws-cdk-lib";
import { Template } from "aws-cdk-lib/assertions";
import { Alarm, Metric } from "aws-cdk-lib/aws-cloudwatch";
import { LayertwoAlarmAction } from "../src";

describe("LayertwoAlarmAction", () => {
  it("publishes alarms to the regional alarms topic in the monitoring account", () => {
    const stack = new Stack(new App(), "Test", {
      env: { account: "111122223333", region: "eu-west-1" },
    });

    const alarm = new Alarm(stack, "Alarm", {
      metric: new Metric({ namespace: "AWS/Lambda", metricName: "Errors" }),
      threshold: 1,
      evaluationPeriods: 1,
    });
    alarm.addAlarmAction(new LayertwoAlarmAction(stack, "Action"));

    Template.fromStack(stack).hasResourceProperties("AWS::CloudWatch::Alarm", {
      AlarmActions: ["arn:aws:sns:eu-west-1:833207323866:alarms"],
    });
  });
});
