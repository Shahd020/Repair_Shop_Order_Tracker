
#!/usr/bin/env bash

set -euo pipefail

source "$(dirname "$0")/_lib.sh"

TOPIC_NAME="order-events"
QUEUE_NAME="notification-queue"
DLQ_NAME="notification-dlq"

echo "Creating SNS and SQS resources..."

# Create SNS topic
TOPIC_ARN=$(awsl sns create-topic \
    --name "$TOPIC_NAME" \
    --query 'TopicArn' \
    --output text)

echo "SNS topic ready: $TOPIC_ARN"

# Create dead-letter queue
DLQ_URL=$(awsl sqs create-queue \
    --queue-name "$DLQ_NAME" \
    --query 'QueueUrl' \
    --output text)

DLQ_ARN=$(awsl sqs get-queue-attributes \
    --queue-url "$DLQ_URL" \
    --attribute-names QueueArn \
    --query 'Attributes.QueueArn' \
    --output text)

echo "Dead-letter queue ready."

# Create notification queue
QUEUE_URL=$(awsl sqs create-queue \
    --queue-name "$QUEUE_NAME" \
    --query 'QueueUrl' \
    --output text)

QUEUE_ARN=$(awsl sqs get-queue-attributes \
    --queue-url "$QUEUE_URL" \
    --attribute-names QueueArn \
    --query 'Attributes.QueueArn' \
    --output text)

echo "Notification queue ready."

# Configure redrive policy: 3 failed attempts
REDRIVE_POLICY="{\"deadLetterTargetArn\":\"$DLQ_ARN\",\"maxReceiveCount\":\"3\"}"

awsl sqs set-queue-attributes \
    --queue-url "$QUEUE_URL" \
    --attributes "RedrivePolicy='$REDRIVE_POLICY'"

echo "Dead-letter policy configured."

# Allow SNS topic to send messages to SQS
QUEUE_POLICY="{\"Version\":\"2012-10-17\",\"Statement\":[{\"Sid\":\"AllowSNS\",\"Effect\":\"Allow\",\"Principal\":{\"Service\":\"sns.amazonaws.com\"},\"Action\":\"sqs:SendMessage\",\"Resource\":\"$QUEUE_ARN\",\"Condition\":{\"ArnEquals\":{\"aws:SourceArn\":\"$TOPIC_ARN\"}}}]}"

awsl sqs set-queue-attributes \
    --queue-url "$QUEUE_URL" \
    --attributes "Policy='$QUEUE_POLICY'"

echo "SQS permissions configured."

# Subscribe SQS queue only if not already subscribed
SUBSCRIPTION_ARN=$(awsl sns list-subscriptions-by-topic \
    --topic-arn "$TOPIC_ARN" \
    --query "Subscriptions[?Endpoint=='$QUEUE_ARN'].SubscriptionArn | [0]" \
    --output text)

if [[ "$SUBSCRIPTION_ARN" == "None" || -z "$SUBSCRIPTION_ARN" ]]; then
    awsl sns subscribe \
        --topic-arn "$TOPIC_ARN" \
        --protocol sqs \
        --notification-endpoint "$QUEUE_ARN"

    echo "SNS subscription configured."
else
    echo "SNS subscription already exists. Skipping."
fi

echo "SNS/SQS setup completed."
