import {
	INodeProperties,
	IExecuteFunctions,
	IDataObject,
	NodeOperationError,
} from 'n8n-workflow';
import { OperationExecutor, RequestOptions } from './types';

export const aiOperations: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: {
			show: {
				resource: ['ai'],
			},
		},
		options: [
			{
				name: 'Chat',
				value: 'chat',
				description: 'Chat with AI (OpenAI, Gemini, Claude)',
				action: 'Chat with ai',
			},
			{
				name: 'Delete History',
				value: 'deleteHistory',
				description: 'Delete your chat history',
				action: 'Delete ai history',
			},
			{
				name: 'Generate Image',
				value: 'image',
				description: 'Generate image from prompt',
				action: 'Generate an ai image',
			},
		],
		default: 'chat',
	},
];

export const aiProperties: INodeProperties[] = [
	// ── AI: Provider ──
	{
		displayName: 'Provider',
		name: 'provider',
		type: 'options',
		options: [
			{
				name: 'Claude (Anthropic)',
				value: 'claude',
			},
			{
				name: 'Gemini (Google)',
				value: 'gemini',
			},
			{
				name: 'OpenAI (GPT-4o)',
				value: 'openai',
			},
		],
		default: 'gemini',
		description: 'The AI provider to use',
		displayOptions: {
			show: {
				resource: ['ai'],
				operation: ['image'],
			},
		},
	},

	// ── AI: Model ──
	{
		displayName: 'Model',
		name: 'model',
		type: 'string',
		default: 'gemini-3.1-flash-lite',
		description: 'The model to use (e.g. gemini-3.1-flash-lite, gpt-4o, claude-3-5-sonnet)',
		displayOptions: {
			show: {
				resource: ['ai'],
				operation: ['chat'],
			},
		},
	},

	// ── AI: Conversation ID ──
	{
		displayName: 'Conversation ID',
		name: 'conversationId',
		type: 'string',
		default: '',
		description: 'Unique key or UUID to keep track of the chat history',
		displayOptions: {
			show: {
				resource: ['ai'],
				operation: ['chat'],
			},
		},
	},

	// ── AI: Chat Message ──
	{
		displayName: 'Message',
		name: 'aiMessage',
		type: 'string',
		default: '',
		required: true,
		placeholder: 'How can you help me today?',
		description: 'The message to send to the AI',
		displayOptions: {
			show: {
				resource: ['ai'],
				operation: ['chat'],
			},
		},
	},

	// ── AI: Image Prompt ──
	{
		displayName: 'Prompt',
		name: 'prompt',
		type: 'string',
		default: '',
		required: true,
		placeholder: 'A futuristic city at sunset',
		description: 'The image description for AI to generate',
		displayOptions: {
			show: {
				resource: ['ai'],
				operation: ['image'],
			},
		},
	},
];

export const executeAiOperations: OperationExecutor = async function (
	this: IExecuteFunctions,
	operation: string,
	itemIndex: number,
): Promise<IDataObject | IDataObject[]> {
	const credentials = await this.getCredentials('honoWaApi');
	const baseUrl = (credentials.baseUrl as string).replace(/\/$/, '');

	let responseData: IDataObject;

	if (operation === 'chat') {
		const message = this.getNodeParameter('aiMessage', itemIndex) as string;
		const model = this.getNodeParameter('model', itemIndex) as string;
		const conversationId = this.getNodeParameter('conversationId', itemIndex) as string;
		const apiKey = credentials.apiKey as string;

		const payload = {
			messages: [
				{
					role: 'user',
					content: message,
				},
			],
			conversationId: conversationId || undefined,
			model: model || undefined,
			tools: [],
			data: {},
		};

		const response = await fetch(`${baseUrl}/api/ai/chat`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'X-API-Key': apiKey,
			},
			body: JSON.stringify(payload),
		});

		if (!response.ok) {
			const errorText = await response.text();
			throw new NodeOperationError(
				this.getNode(),
				`API Request failed with status ${response.status}: ${errorText}`,
				{ itemIndex },
			);
		}

		if (!response.body) {
			throw new NodeOperationError(
				this.getNode(),
				'Response body is empty',
				{ itemIndex },
			);
		}

		let fullText = '';
		let responseConversationId = '';
		const reader = response.body.getReader();
		const decoder = new TextDecoder('utf-8');
		let buffer = '';

		while (true) {
			const { done, value } = await reader.read();
			if (done) {
				break;
			}
			buffer += decoder.decode(value, { stream: true });
			const lines = buffer.split('\n');
			buffer = lines.pop() || '';

			for (const line of lines) {
				const trimmed = line.trim();
				if (!trimmed) continue;

				if (trimmed.startsWith('data:')) {
					const dataStr = trimmed.slice(5).trim();
					if (dataStr === '[DONE]') {
						continue;
					}
					try {
						const parsed = JSON.parse(dataStr);
						if (parsed.text) {
							fullText += parsed.text;
						} else if (parsed.response) {
							fullText += parsed.response;
						} else if (parsed.content) {
							fullText += parsed.content;
						} else if (parsed.choices?.[0]?.delta?.content) {
							fullText += parsed.choices[0].delta.content;
						} else if (typeof parsed === 'string') {
							fullText += parsed;
						}
						if (parsed.conversationId) {
							responseConversationId = parsed.conversationId;
						}
					} catch {
						fullText += dataStr;
					}
				} else if (trimmed.startsWith('0:')) {
					const dataStr = trimmed.slice(2).trim();
					try {
						const parsed = JSON.parse(dataStr);
						if (typeof parsed === 'string') {
							fullText += parsed;
						} else {
							fullText += dataStr;
						}
					} catch {
						fullText += dataStr;
					}
				}
			}
		}

		if (buffer) {
			const trimmed = buffer.trim();
			if (trimmed.startsWith('data:')) {
				const dataStr = trimmed.slice(5).trim();
				if (dataStr !== '[DONE]') {
					try {
						const parsed = JSON.parse(dataStr);
						if (parsed.text) {
							fullText += parsed.text;
						} else if (parsed.response) {
							fullText += parsed.response;
						} else if (parsed.content) {
							fullText += parsed.content;
						} else if (parsed.choices?.[0]?.delta?.content) {
							fullText += parsed.choices[0].delta.content;
						} else if (typeof parsed === 'string') {
							fullText += parsed;
						}
						if (parsed.conversationId) {
							responseConversationId = parsed.conversationId;
						}
					} catch {
						fullText += dataStr;
					}
				}
			} else if (trimmed.startsWith('0:')) {
				const dataStr = trimmed.slice(2).trim();
				try {
					const parsed = JSON.parse(dataStr);
					if (typeof parsed === 'string') {
						fullText += parsed;
					} else {
						fullText += dataStr;
					}
				} catch {
					fullText += dataStr;
				}
			}
		}

		responseData = {
			text: fullText,
			conversationId: responseConversationId || conversationId,
		};
	} else if (operation === 'image') {
		const prompt = this.getNodeParameter('prompt', itemIndex) as string;
		const provider = this.getNodeParameter('provider', itemIndex) as string;

		const options: RequestOptions = {
			method: 'POST',
			url: `${baseUrl}/api/ai/image`,
			body: { prompt, provider },
		};
		responseData = (await this.helpers.httpRequestWithAuthentication.call(
			this,
			'honoWaApi',
			options,
		)) as IDataObject;
	} else if (operation === 'deleteHistory') {
		const options: RequestOptions = {
			method: 'DELETE',
			url: `${baseUrl}/api/ai/history`,
		};
		responseData = (await this.helpers.httpRequestWithAuthentication.call(
			this,
			'honoWaApi',
			options,
		)) as IDataObject;
	} else {
		throw new NodeOperationError(
			this.getNode(),
			`Unknown AI operation: ${operation}`,
			{ itemIndex },
		);
	}

	return responseData;
};
