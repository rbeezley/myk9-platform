import React from 'react';
import { FileText } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import type { ClassTemplate } from '@/types/template.types';

interface TemplatePickerCardProps {
  trialName: string;
  templates: readonly ClassTemplate[];
  selectedTemplate: ClassTemplate | null;
  onTemplateSelected: (templateId: string) => void;
}

/** The Classes step's template picker for one trial, shown when more than one template fits. */
export const TemplatePickerCard: React.FC<TemplatePickerCardProps> = ({
  trialName,
  templates,
  selectedTemplate,
  onTemplateSelected,
}) => (
  <Card>
    <CardHeader>
      <CardTitle className="flex items-center gap-2">
        <FileText className="h-5 w-5" />
        Select Template for {trialName}
      </CardTitle>
    </CardHeader>
    <CardContent>
      <div className="space-y-4">
        <div>
          <label className="block text-sm font-medium mb-2">Available Templates</label>
          <Select
            value={selectedTemplate?.id || ''}
            onValueChange={value => onTemplateSelected(String(value ?? ''))}
          >
            <SelectTrigger>
              <SelectValue placeholder="Select a template">
                {selectedTemplate?.id
                  ? selectedTemplate.templateName || 'Unnamed Template'
                  : undefined}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {templates.map(template => {
                const orgValue =
                  typeof template.organization === 'object'
                    ? String(Object.values(template.organization)[0] || 'Unknown')
                    : String(template.organization || 'Unknown');
                const showTypeValue =
                  typeof template.trialType === 'object'
                    ? String(Object.values(template.trialType)[0] || 'Unknown')
                    : String(template.trialType || 'Unknown');
                const templateName = template.templateName || 'Unnamed Template';

                return (
                  <SelectItem key={template.id} value={template.id}>
                    {templateName} ({orgValue} - {showTypeValue})
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
        </div>

        {selectedTemplate && (
          <div className="myk9-template-card">
            <div className="myk9-template-header">
              <div className="myk9-template-title-section">
                <FileText className="myk9-template-icon" />
                <h3 className="myk9-template-title">
                  {selectedTemplate.templateName || 'Unnamed Template'}
                </h3>
              </div>
            </div>

            <div className="myk9-template-content">
              <div className="myk9-template-details">
                <div className="myk9-template-detail-item">
                  <span className="myk9-template-label">Classes Available:</span>
                  <span className="myk9-template-value">
                    {selectedTemplate.classDefinitions?.length || 0} classes
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </CardContent>
  </Card>
);
