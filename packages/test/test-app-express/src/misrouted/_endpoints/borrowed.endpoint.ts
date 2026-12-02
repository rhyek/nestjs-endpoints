import workspace from '../../workspace/router';

export default workspace.query({
  handler: ({ workspace }) => workspace.name(),
});
