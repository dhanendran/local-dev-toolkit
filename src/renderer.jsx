import DevToolkit from './DevToolkit';
import fs from 'fs-extra';
import path from 'path';

const packageJSON = fs.readJsonSync(path.join(__dirname, '../package.json'));
const addonID = packageJSON.slug;

export default function (context) {
	const { React, hooks } = context;

	/*
	 * Adds a "Dev Toolkit" item to the per-site Tools menu. The `path` is
	 * relative to the currently viewed site, e.g. `/main/site-info/:siteID/<path>`.
	 */
	hooks.addFilter('siteInfoToolsItem', (menu) => [
		...menu,
		{
			menuItem: 'Dev Toolkit',
			path: `/${addonID}`,
			render: (props) => <DevToolkit {...props} />,
		},
	]);
}
