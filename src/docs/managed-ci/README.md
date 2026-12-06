# Managed CI

Principia uses Telete to run CI for an approved Ashtray draft. The project
defines the workflows that you can select and what each workflow does.

For example, open a saved draft in a project that offers a check workflow.
Select that workflow and select **Approve with CI**. Open **CI status** in
the draft to follow the job after implementation. Select **Telete** in the
sidebar to see the active and queued jobs across projects.

## Workflow endpoints

| Endpoint | What success means |
| --- | --- |
| **Individual CI** (`check`) | The configured checks passed for the individual job. |
| **Local installation** (`installation`) | The configured local installation completed. |
| **Deployment** (`deployment`) | The configured deployment completed. For a shared release, check the result of that release. |

## Documentation

- [Approve a draft](../ashtray.md#approve-a-draft) to start implementation.
- [View active and queued jobs](operation.md#view-active-and-queued-jobs) in
  the Telete dashboard.
- [Operate managed CI](operation.md) to follow a job and recover it when it
  needs action.
- [Edit and dry-run a Telete configuration](configuration.md#edit-a-telete-configuration)
  from a project.
- [Define managed CI workflows](configuration.md#define-a-workflow) to offer
  workflows for draft approval.
- [Operate Principia CI](../../../ci/docs/operation.md#use-managed-ci-for-principia)
  for the workflows in this repository.

Read `man telete` for Telete commands, queue behavior, and workflow rules.
