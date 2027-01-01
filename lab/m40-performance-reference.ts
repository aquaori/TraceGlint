// Private reference used only in qualified self-test arms, never copied to
// any formal independent agent kit. Same exact source transformation as the
// real initial qualification, not the only valid repair.
import assert from 'node:assert/strict'
export function referenceFiles(original:Map<string,Buffer>){
 const fixed=new Map(original)
function replace(file:string,old:string,next:string){
 const text=original.get(file)!.toString('utf8');assert.equal(text.split(old).length,2,'unique private reference patch')
 fixed.set(file,Buffer.from(text.replace(old,next)))
}
// This is the untouched upstream app's actual repeated storage/refilter path.
// Reference is a plausible independent improvement, not required to be the
// agent's solution. Keep active DOM nodes and normal single-item actions.
replace('store.js','    Store.prototype.drop = function (callback) {',
'    Store.prototype.removeCompleted = function (callback) {\n        var data = JSON.parse(MemoryStorage[this._dbName]);\n        var removed = [];\n        data.todos = data.todos.filter(function (todo) {\n            if (todo.completed === true) { removed.push(todo.id); return false; }\n            return true;\n        });\n        MemoryStorage[this._dbName] = JSON.stringify(data);\n        callback.call(this, removed);\n    };\n\n    Store.prototype.drop = function (callback) {')
replace('model.js','    Model.prototype.removeAll = function (callback) {','    Model.prototype.removeCompleted = function (callback) {\n        this.storage.removeCompleted(callback);\n    };\n\n    Model.prototype.removeAll = function (callback) {')
const ctrl=original.get('controller.js')!.toString('utf8')
const start=ctrl.indexOf('    Controller.prototype.removeCompletedItems = function () {'),end=ctrl.indexOf('\n    };',start)
assert.ok(start>0&&end>start)
replace('controller.js',ctrl.slice(start,end+7),'    Controller.prototype.removeCompletedItems = function () {\n        var self = this;\n        self.model.removeCompleted(function (ids) {\n            ids.forEach(function (id) {\n                self.view.render("removeItem", id);\n            });\n            self._filter();\n        });\n    };')

 return fixed
}
