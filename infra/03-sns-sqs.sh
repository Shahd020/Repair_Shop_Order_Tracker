#!/usr/bin/env bash
# Creates the event pipeline (Service 2):
#   SNS topic order-events  ->  SQS notification-queue  ->  (after 3 failed receives) notification-dlq
# Raw message delivery is OFF: each SQS message body is SNS's JSON wrapper, and our event
# is a STRING inside it -> JSON.parse(JSON.parse(record.body).Message)

set -euo pipefail

source "$(dirname "$0")/_lib.sh" || exit 1

TOPIC_NAME="order-events"
QUEUE_NAME="notification-queue"
DLQ_NAME="notification-dlq"

# create-topic / create-queue return the existing one if it already exists (safe to re-run).
TOPIC_ARN=$(awsl sns create-topic --name "$TOPIC_NAME" --query 'TopicArn' --output text)
echo "SNS topic $TOPIC_NAME: ready"

DLQ_URL=$(awsl sqs create-queue --queue-name "$DLQ_NAME" --query 'QueueUrl' --output text)
DLQ_ARN=$(awsl sqs get-queue-attributes --queue-url "$DLQ_URL" \
    --attribute-names QueueArn --query 'Attributes.QueueArn' --output text)
echo "SQS queue $DLQ_NAME: ready"

QUEUE_URL=$(awsl sqs create-queue --queue-name "$QUEUE_NAME" --query 'QueueUrl' --output text)
QUEUE_ARN=$(awsl sqs get-queue-attributes --queue-url "$QUEUE_URL" \
    --attribute-names QueueArn --query 'Attributes.QueueArn' --output text)
echo "SQS queue $QUEUE_NAME: ready"

# After 3 failed receives a message moves to the dead-letter queue.
REDRIVE_POLICY="{\"deadLetterTargetArn\":\"$DLQ_ARN\",\"maxReceiveCount\":\"3\"}"
awsl sqs set-queue-attributes --queue-url "$QUEUE_URL" \
    --attributes "RedrivePolicy='$REDRIVE_POLICY'" >/dev/null
echo "Redrive policy: $QUEUE_NAME -> $DLQ_NAME after 3 receives"

# Only our SNS topic may send messages to the queue.
QUEUE_POLICY="{\"Version\":\"2012-10-17\",\"Statement\":[{\"Sid\":\"AllowSNS\",\"Effect\":\"Allow\",\"Principal\":{\"Service\":\"sns.amazonaws.com\"},\"Action\":\"sqs:SendMessage\",\"Resource\":\"$QUEUE_ARN\",\"Condition\":{\"ArnEquals\":{\"aws:SourceArn\":\"$TOPIC_ARN\"}}}]}"
awsl sqs set-queue-attributes --queue-url "$QUEUE_URL" \
    --attributes "Policy='$QUEUE_POLICY'" >/dev/null
echo "Queue policy: only $TOPIC_NAME may send"

# Subscribe the queue to the topic, only once.
SUBSCRIPTION_ARN=$(awsl sns list-subscriptions-by-topic --topic-arn "$TOPIC_ARN" \
    --query "Subscriptions[?Endpoint=='$QUEUE_ARN'].SubscriptionArn | [0]" --output text)

if [[ "$SUBSCRIPTION_ARN" == "None" || -z "$SUBSCRIPTION_ARN" ]]; then
    awsl sns subscribe --topic-arn "$TOPIC_ARN" --protocol sqs \
        --notification-endpoint "$QUEUE_ARN" >/dev/null
    echo "Subscription $TOPIC_NAME -> $QUEUE_NAME: created"
else
    echo "Subscription $TOPIC_NAME -> $QUEUE_NAME: already exists"
fi
