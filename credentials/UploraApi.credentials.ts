import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class UploraApi implements ICredentialType {
	name = 'uploraApi';

	displayName = 'Uplora API';

	icon: Icon = { light: 'file:../icons/uplora.svg', dark: 'file:../icons/uplora.dark.svg' };

	documentationUrl = 'https://developers.uplora.io/integrations/n8n';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			placeholder: 'upl_...',
			description:
				'Your personal key. Make one in Uplora, under <a href="https://uplora.io/app/agents" target="_blank">AI agents and API</a>, and choose what it may do: drafts only, drafts and scheduling, or everything. The Uplora Trigger needs the workspace owner\'s key, set to Everything.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey.trim()}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: 'https://uplora.io/api/v1',
			url: '/me',
		},
		rules: [
			{
				type: 'responseCode',
				properties: {
					value: 401,
					message:
						"Uplora doesn't know this key, or it was switched off. Keys are in Uplora, under AI agents and API.",
				},
			},
			{
				type: 'responseCode',
				properties: {
					value: 402,
					message: 'This workspace is on Free. API keys work on every paid plan, from Starter.',
				},
			},
		],
	};
}
