import {
	App,
	Editor,
	MarkdownView,
	MarkdownFileInfo,
	Modal,
	Notice,
	Plugin,
	DateValue,
	Setting,
	TFile,
} from 'obsidian';

interface ReminderUnit {
	message: string;
	targetDate: string;
}

interface ReminderData {
	lastChecked: string;
	reminders: ReminderUnit[];
}

function getCurrentDate(): DateValue {
	const formattedDate = window.moment().format('YYYY-MM-DDTHH:mm:ss');
	const result = DateValue.parseFromString(formattedDate);

	if (!result) {
		throw new Error('Failed to parse current date');
	}

	return result.dateOnly();
}

const DefaultReminderData: Partial<ReminderData> = {
	lastChecked: getCurrentDate().toString(),
	reminders: [],
};

export default class ToolboxPlugin extends Plugin {
	data!: ReminderData;

	async onload() {
		await this.loadReminderData();

		const statusBarItemEl = this.addStatusBarItem();
		statusBarItemEl.setText('mak toolbox loaded');

		this.addCommand({
			id: 'status',
			name: 'check reminder status',
			editorCallback: async (
				_: Editor,
				_ctx: MarkdownView | MarkdownFileInfo,
			) => {
				await this.loadReminderData();

				let freshMessage = this.data.reminders.at(-1)?.message;

				let mostRecentMsg =
					this.data.reminders.length === 0 ? '[]' : freshMessage;

				let msg = `Reminder Count: ${this.data.reminders.length}
				Last Checked: ${this.data.lastChecked.toString()}
				Most Recent Message: ${mostRecentMsg}`;
				new Notice(msg);
			},
		});

		this.addCommand({
			id: 'flush',
			name: 'flush reminders',
			editorCallback: async (
				_: Editor,
				_ctx: MarkdownView | MarkdownFileInfo,
			) => {
				await this.loadReminderData();

				for (const unit of this.data.reminders) {
					await this.appendToDump(unit.message);
				}

				this.data.reminders = [];
				await this.saveReminderData();
			},
		});

		this.addCommand({
			id: 'remind',
			name: 'move text to reminder',
			editorCallback: async (
				editor: Editor,
				_ctx: MarkdownView | MarkdownFileInfo,
			) => {
				let payload = '';
				let consumeText = () => {};

				if (editor.somethingSelected()) {
					payload = editor.getSelection();
					consumeText = () => {
						editor.replaceSelection('');
					};
				} else {
					let current_line_number = editor.getCursor().line;
					let current_line = editor.getLine(current_line_number);
					let line_start = { line: current_line_number, ch: 0 };
					let line_end = {
						line: current_line_number,
						ch: current_line.length,
					};
					payload = editor.getLine(current_line_number);

					consumeText = () => {
						editor.replaceRange('', line_start, line_end);
					};
				}

				if (payload === '') {
					return;
				}

				new DatePicker(this.app, async (pickedDate) => {
					let newUnit: ReminderUnit = {
						message: payload,
						targetDate: pickedDate,
					};

					await this.loadReminderData();

					this.data.reminders.push(newUnit);

					new Notice(`Set reminder for ${pickedDate}`);
					consumeText();
					await this.saveReminderData();
				}).open();
			},
		});

		this.registerInterval(
			window.setInterval(() => void this.checkReminders(), 1 * 60 * 1000),
		);
	}

	async checkReminders() {
		let currentDay = getCurrentDate();
		await this.runCheck(currentDay);
	}

	async runCheck(currentDay: DateValue) {
		await this.loadReminderData();
		let lastDay = DateValue.parseFromString(this.data.lastChecked);

		if (!lastDay) {
			throw Error('missing last day');
		}

		if (currentDay < lastDay.dateOnly()) {
			return;
		}

		new Notice('Checking Reminders...');

		let newList: ReminderUnit[] = [];

		for (const unit of this.data.reminders) {
			const targetDate = DateValue.parseFromString(unit.targetDate);

			if (targetDate === null) {
				return;
			}

			if (currentDay >= targetDate) {
				await this.appendToDump(unit.message);
			} else {
				newList.push(unit);
			}
		}

		this.data.lastChecked = currentDay.toString();
		this.data.reminders = newList;
		void this.saveReminderData();
	}

	onunload() {}

	async loadReminderData() {
		this.data = Object.assign(
			{},
			DefaultReminderData,
			await this.loadData(),
		) as ReminderData;
	}

	async saveReminderData() {
		await this.saveData(this.data);
	}

	async appendToDump(input: string) {
		const dumpFile = this.app.vault.getAbstractFileByPath('Mind/dump.md');

		if (!dumpFile) {
			return;
		}

		if (dumpFile instanceof TFile) {
			await this.app.vault.append(dumpFile, '\n' + '\n' + input);
		} else {
			throw Error('error handling dump file');
		}
	}
}

export class DatePicker extends Modal {
	result = getCurrentDate().toString();
	onSubmit: (result: string) => Promise<void>;

	constructor(app: App, onSubmit: (result: string) => Promise<void>) {
		super(app);
		this.onSubmit = onSubmit;
	}

	onOpen() {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.createEl('h2', { text: 'Set a reminder' });

		new Setting(contentEl)
			.setName('Date')
			.setDesc('Set a date')
			.addText((text) => {
				text.inputEl.type = 'date';
				text.setValue(getCurrentDate().toString()).onChange((value) => {
					this.result = value;
				});
			});

		new Setting(contentEl).addButton((btn) =>
			btn
				.setButtonText('Submit')
				.setCta()
				.onClick(async () => {
					this.close();
					await this.onSubmit(this.result);
				}),
		);
	}

	onClose() {
		this.contentEl.empty();
	}
}
